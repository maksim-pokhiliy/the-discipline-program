import { type Prisma } from "@prisma/client";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling, textOf } from "../../test/billing-observers";
import { cleanupRaw } from "../../test/helpers";
import { createInvoicedPurchase } from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  MS_PER_SECOND,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import {
  after,
  createRenewalRecord,
  createSubscriber,
  PERIOD_END,
  type Subscriber,
} from "../../test/renewal-fixtures";
import {
  createPaidSubscription,
  createPlanOnSale,
  createProductOnSale,
  listPurchases,
  type ProductOnSale,
  readPurchase,
  readSubscription,
} from "../../test/storefront-fixtures";

import { encryptCardToken } from "./card-token-cipher";
import { claimRenewal } from "./renewal-claim";

const NOW = after(PURCHASE_NOW, 2 * MS_PER_HOUR);
const HALF_AN_HOUR_LATER = after(NOW, 30 * MS_PER_MINUTE);
const DAY_LATER = after(NOW, MS_PER_DAY);
const HELD = "billing.renewal.held";

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const claim = ({ buyer, onSale }: Pick<PurchaseStand, "buyer" | "onSale">) =>
  claimRenewal({ userId: buyer.id, productId: onSale.product.id, now: NOW });

const createDue = async (): Promise<Subscriber> => {
  const subscriber = await createSubscriber(ids);

  subscriber.stand.clock.set(NOW);

  return subscriber;
};

type Blocker = (stand: PurchaseStand) => Promise<unknown>;

const BLOCKERS: [name: string, put: Blocker][] = [
  ["an open page", (stand) => createInvoicedPurchase(stand)],
  [
    "a purchase claimed 29 seconds ago",
    (stand) =>
      createInvoicedPurchase(stand, {
        stage: "CLAIMED",
        createdAt: after(NOW, -29 * MS_PER_SECOND),
      }),
  ],
  [
    "a charge of 23 hours without an outcome",
    (stand) => createRenewalRecord(stand, { ageMs: 23 * MS_PER_HOUR }),
  ],
];

const WHERE: [name: string, productOf: (stand: PurchaseStand) => Promise<ProductOnSale>][] = [
  ["of the same product", async ({ onSale }) => onSale],
  [
    "of a product that shares a plan",
    async ({ onSale }) =>
      createProductOnSale(ids, { plans: [...onSale.plans, await createPlanOnSale(ids)] }),
  ],
];

const BLOCKED_CASES = WHERE.flatMap(([where, productOf]) =>
  BLOCKERS.map(([what, put]) => ({ where, productOf, what, put })),
);

describe("a due row whose program is being paid for in another way", () => {
  it.each(BLOCKED_CASES)("is put off by half an hour: $what $where", async ({ productOf, put }) => {
    const { stand, subscription } = await createDue();

    await put({ ...stand, onSale: await productOf(stand) });

    const before = await listPurchases(stand.buyer.id);

    expect(await claim(stand)).toEqual({ kind: "not-charged", reason: "IN_THE_WAY" });
    expect(await listPurchases(stand.buyer.id)).toEqual(before);
    expect(await readSubscription(subscription.id)).toEqual({
      ...subscription,
      nextChargeAt: HALF_AN_HOUR_LATER,
      updatedAt: expect.any(Date),
    });
  });

  it.each([
    [
      "an open page of an unrelated product",
      async (stand: PurchaseStand) =>
        createInvoicedPurchase({ ...stand, onSale: await createProductOnSale(ids) }),
    ],
    [
      "a purchase claimed 31 seconds ago",
      (stand: PurchaseStand) =>
        createInvoicedPurchase(stand, {
          stage: "CLAIMED",
          createdAt: after(NOW, -31 * MS_PER_SECOND),
        }),
    ],
    [
      "a page that was closed",
      (stand: PurchaseStand) => createInvoicedPurchase(stand, { stage: "CLOSED" }),
    ],
  ])("is charged over %s", async (_name, put) => {
    const { stand } = await createDue();

    await put(stand);

    expect(await claim(stand)).toMatchObject({ kind: "claimed" });
  });
});

const ageAt = (createdAt: Date): number => NOW.getTime() - createdAt.getTime();

describe("a due row whose earlier charge a person has to look at", () => {
  it.each([
    ["at the end of the period", PERIOD_END],
    ["an hour after it", after(PERIOD_END, MS_PER_HOUR)],
  ])("is held for a day, with an error, for a charge made %s", async (_name, createdAt) => {
    const { stand, subscription, purchase } = await createDue();
    const doubtful = await createRenewalRecord(stand, {
      stage: "UNCONFIRMED",
      failureCode: "NO_ANSWER",
      ageMs: ageAt(createdAt),
    });
    const { reports, linesOf } = observeBilling();

    expect(await claim(stand)).toEqual({ kind: "not-charged", reason: "HELD" });
    expect(await readPurchase(doubtful.id)).toEqual(doubtful);
    expect(await listPurchases(stand.buyer.id)).toEqual([purchase, doubtful]);
    expect(await readSubscription(subscription.id)).toEqual({
      ...subscription,
      nextChargeAt: DAY_LATER,
      updatedAt: expect.any(Date),
    });
    expect(linesOf(HELD)).toMatchObject([{ level: "error" }]);
    expect(reports).toHaveLength(1);
    expect(textOf(linesOf(HELD))).toMatch(new RegExp([subscription.id, doubtful.id].join("|")));
  });

  it("is charged when that charge belongs to an earlier period", async () => {
    const { stand } = await createDue();

    await createRenewalRecord(stand, {
      stage: "UNCONFIRMED",
      failureCode: "NO_ANSWER",
      ageMs: ageAt(after(PERIOD_END, -1)),
    });

    expect(await claim(stand)).toMatchObject({ kind: "claimed" });
  });
});

type Overrides = Partial<Prisma.PurchaseUncheckedCreateInput>;

const WITHOUT_TERMS: [name: string, records: Overrides[]][] = [
  ["no purchase at all", []],
  ["a paid one-off purchase only", [{ stage: "PAID", deliveredAt: PERIOD_END }]],
  ["an auto-renewing purchase that was never paid", [{ stage: "CLOSED", autoRenew: true }]],
];

describe("a due row that no paid auto-renewing record stands behind", () => {
  it.each(WITHOUT_TERMS)("is held for a day, with an error: %s", async (_name, records) => {
    const stand = await createPurchaseStand(ids);
    const subscription = await createPaidSubscription(stand.buyer.id, stand.onSale, {
      autoRenew: true,
      cardToken: encryptCardToken("synthetic-card-token-01", stand.buyer.id),
      currentPeriodStart: after(PERIOD_END, -28 * MS_PER_DAY),
      currentPeriodEnd: PERIOD_END,
    });

    for (const overrides of records) {
      await createInvoicedPurchase(stand, {
        createdAt: after(PERIOD_END, -28 * MS_PER_DAY),
        ...overrides,
      });
    }

    const before = await listPurchases(stand.buyer.id);
    const { reports, linesOf } = observeBilling();

    expect(await claim(stand)).toMatchObject({ kind: "not-charged" });
    expect(await listPurchases(stand.buyer.id)).toEqual(before);
    expect(await readSubscription(subscription.id)).toEqual({
      ...subscription,
      nextChargeAt: DAY_LATER,
      updatedAt: expect.any(Date),
    });
    expect(linesOf(HELD)).toMatchObject([{ level: "error" }]);
    expect(reports).toHaveLength(1);
    expect(textOf(linesOf(HELD))).toMatch(
      new RegExp([subscription.id, stand.buyer.id, stand.onSale.product.id].join("|")),
    );
    expect(await cleanupRaw.transaction.count({ where: { userId: stand.buyer.id } })).toBe(0);
  });
});
