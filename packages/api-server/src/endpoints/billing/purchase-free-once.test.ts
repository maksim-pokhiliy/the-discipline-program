import { type Prisma } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import { AppError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { answersOf, holdTransaction, outcomeOf } from "../../test/concurrency";
import { untilAllWait } from "../../test/lock-waiters";
import {
  listCoachesOf,
  listLiveEnrollments,
  listTransactions,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import {
  createPaidSubscription,
  createProductOnSale,
  listPurchases,
} from "../../test/storefront-fixtures";

const PARALLEL_REQUESTS = 10;
const LONG_AFTER = new Date("2027-08-01T12:00:00.000Z");
const GRANTED = {
  kind: "answered",
  answer: { pageUrl: null, expiresAt: null, alreadyPaid: [] },
};

const refusedAs = (reason: string) => ({
  kind: "refused",
  code: "NOT_FOR_SALE",
  statusCode: 409,
  details: { reason },
});

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const daysFromNow = (days: number): Date => new Date(PURCHASE_NOW.getTime() + days * MS_PER_DAY);

const createFreeStand = async (offersAutoRenew = false): Promise<PurchaseStand> =>
  createPurchaseStand(
    ids,
    await createProductOnSale(ids, { price: { amountCents: 0, autoRenew: offersAutoRenew } }),
  );

const start = ({ api, buyer, onSale }: PurchaseStand, autoRenew = false) =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew }));

type OwnRow = Partial<Omit<Prisma.SubscriptionUncheckedCreateInput, "userId" | "productId">>;

const OPEN_ROW: OwnRow = {
  autoRenew: false,
  currentPeriodStart: daysFromNow(-10),
  currentPeriodEnd: daysFromNow(18),
};

const OWN_ROWS: [name: string, row: OwnRow][] = [
  ["a paid", OPEN_ROW],
  ["a granted", { ...OPEN_ROW, provider: "MANUAL", priceId: null }],
  [
    "an expired",
    {
      status: "EXPIRED",
      autoRenew: false,
      currentPeriodStart: daysFromNow(-60),
      currentPeriodEnd: daysFromNow(-32),
      endedAt: daysFromNow(-32),
    },
  ],
];

describe("a free purchase asked for again", () => {
  it.each([
    ["during its period", daysFromNow(1)],
    ["after its period", LONG_AFTER],
  ])("is refused %s and changes nothing", async (_name, askedAt) => {
    const stand = await createFreeStand();

    expect(await start(stand)).toEqual(GRANTED);

    const before = await readSubscriptionTo(stand.buyer.id, stand.onSale);

    stand.clock.set(askedAt);

    expect(await start(stand)).toMatchObject(refusedAs("FREE_ALREADY_USED"));
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toEqual(before);
    expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
  });

  it("ten times at once is granted once", async () => {
    const stand = await createFreeStand();
    const outcomes = await Promise.all(
      Array.from({ length: PARALLEL_REQUESTS }, () => start(stand)),
    );

    expect(answersOf(outcomes)).not.toEqual([]);

    for (const outcome of outcomes) {
      expect(outcome).toMatchObject(
        outcome.kind === "answered" ? GRANTED : refusedAs("FREE_ALREADY_USED"),
      );
    }

    expect(await listPurchases(stand.buyer.id)).toHaveLength(1);
    expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
    expect(await listLiveEnrollments(stand.buyer.id)).toHaveLength(1);
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      provider: "FREE",
    });
  });
});

describe("two free purchases that wait for the athlete's lock at once", () => {
  it("are one grant when the lock is given back", async () => {
    const stand = await createFreeStand();
    const held = await holdTransaction(
      (tx) =>
        tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing-purchase:${stand.buyer.id}`}))`,
    );
    const starts = [start(stand), start(stand)];

    try {
      await untilAllWait(starts, "pg_advisory_xact_lock");
    } finally {
      await held.commit();
      await Promise.allSettled(starts);
    }

    const outcomes = await Promise.all(starts);

    expect(answersOf(outcomes)).not.toEqual([]);

    for (const outcome of outcomes) {
      expect(outcome).toMatchObject(
        outcome.kind === "answered" ? GRANTED : refusedAs("FREE_ALREADY_USED"),
      );
    }

    expect(await listPurchases(stand.buyer.id)).toHaveLength(1);
    expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
    expect(await listLiveEnrollments(stand.buyer.id)).toHaveLength(1);
  });
});

describe("a free purchase that is refused", () => {
  it.each(OWN_ROWS)("over %s row of his, which stays as it was", async (_name, row) => {
    const stand = await createFreeStand();
    const own = await createPaidSubscription(stand.buyer.id, stand.onSale, row);

    expect(await start(stand)).toMatchObject(refusedAs("FREE_ALREADY_USED"));
    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toEqual(own);
    expect(await listPurchases(stand.buyer.id)).toEqual([]);
  });

  it("over a row that renews itself, because he has it", async () => {
    const stand = await createFreeStand();

    await createPaidSubscription(stand.buyer.id, stand.onSale, { ...OPEN_ROW, autoRenew: true });

    expect(await start(stand)).toMatchObject({ kind: "refused", code: "ALREADY_SUBSCRIBED" });
  });

  it.each([true, false])(
    "in the auto-renewing form, whether the price offers it: %s",
    async (offersAutoRenew) => {
      const stand = await createFreeStand(offersAutoRenew);

      expect(await start(stand, true)).toMatchObject(refusedAs("AUTO_RENEW_NOT_OFFERED"));
      expect(await listPurchases(stand.buyer.id)).toEqual([]);
    },
  );

  it("when every plan of it is already paid for", async () => {
    const stand = await createFreeStand();
    const covering = await createProductOnSale(ids, { plans: stand.onSale.plans });

    await createPaidSubscription(stand.buyer.id, covering, OPEN_ROW);

    expect(await start(stand)).toMatchObject({ kind: "refused", code: "ALREADY_COVERED" });
    expect(await listPurchases(stand.buyer.id)).toEqual([]);
  });
});

describe("a free purchase whose program could not be delivered", () => {
  it("is finished by the next start, which answers as granted", async () => {
    const stand = await createFreeStand();
    const refusal = await refuseWrites({
      table: "lms_plan_enrollments",
      column: "athleteId",
      value: stand.buyer.id,
    });

    try {
      await expect(
        stand.api.start(stand.buyer.id, { priceId: stand.onSale.price.id, autoRenew: false }),
      ).rejects.toSatisfy(
        (error: unknown) => !(error instanceof AppError) || error.statusCode >= 500,
      );
      expect(await refusal.countRefused()).toBeGreaterThan(0);
    } finally {
      await refusal.allow();
    }

    expect(await listPurchases(stand.buyer.id)).toMatchObject([
      { stage: "PAID", deliveredAt: null },
    ]);
    expect(await start(stand)).toEqual(GRANTED);
    expect(await listPurchases(stand.buyer.id)).toMatchObject([
      { stage: "PAID", deliveredAt: expect.any(Date) },
    ]);
    expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
    expect(await listLiveEnrollments(stand.buyer.id)).toHaveLength(1);
    expect(await listCoachesOf(stand.buyer.id)).toHaveLength(1);
  });
});
