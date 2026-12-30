import { type Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { createDueCrowd, readRow } from "../../test/billing-run-fixtures";
import { cleanupRaw } from "../../test/helpers";
import { holdAthleteLock, untilAllWait } from "../../test/lock-waiters";
import { listOwedEmails, listOwedKinds } from "../../test/owed-email-reads";
import { createPurchaseStand, MS_PER_DAY, PURCHASE_NOW } from "../../test/purchase-stand";
import { after, createSubscriber, type Subscriber } from "../../test/renewal-fixtures";
import { archiveProgram } from "../../test/upcoming-end-fixtures";

import { claimRenewal } from "./renewal-claim";
import { remindOfEnds, tellClosedPrograms } from "./upcoming-ends";

const ENDS_AT = after(PURCHASE_NOW, 2 * MS_PER_DAY);
const RUNNING = { form: "running", endsAt: ENDS_AT } as const;
const RENEWS_NO_MORE = { autoRenew: false, cardToken: null };
const TOLD_A_RUN = 300;
const CROWD_TIMEOUT_MS = 60_000;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const changeWhileWaiting = async (
  { stand, subscription }: Subscriber,
  tell: (now: Date) => Promise<number>,
  data: Prisma.SubscriptionUpdateInput,
): Promise<number> => {
  const held = await holdAthleteLock(stand.buyer.id);
  const telling = tell(PURCHASE_NOW);

  try {
    await untilAllWait([telling], "pg_advisory_xact_lock");
    await cleanupRaw.subscription.update({ where: { id: subscription.id }, data });
  } finally {
    await held.commit();
  }

  return telling;
};

const cancelWhileWaiting = (
  subscriber: Subscriber,
  tell: (now: Date) => Promise<number>,
): Promise<number> =>
  changeWhileWaiting(subscriber, tell, { status: "CANCELED", canceledAt: PURCHASE_NOW });

describe("a row that is cancelled while the run waits for its athlete", () => {
  it("gets no notice and keeps what the cancel wrote", async () => {
    const subscriber = await createSubscriber(ids, RUNNING);

    await archiveProgram(subscriber);

    expect(await cancelWhileWaiting(subscriber, tellClosedPrograms)).toBe(0);
    expect(await listOwedKinds(subscriber.stand.buyer.id)).toEqual([]);
  });

  it("gets no reminder", async () => {
    const subscriber = await createSubscriber(ids, { ...RUNNING, subscription: RENEWS_NO_MORE });

    expect(await cancelWhileWaiting(subscriber, remindOfEnds)).toBe(0);
    expect(await listOwedKinds(subscriber.stand.buyer.id)).toEqual([]);
  });
});

describe("a row whose renewal a refund turns off while the run waits for its athlete", () => {
  it("gets no notice of the closed program and stays as the refund left it", async () => {
    const subscriber = await createSubscriber(ids, RUNNING);

    await archiveProgram(subscriber);

    expect(await changeWhileWaiting(subscriber, tellClosedPrograms, RENEWS_NO_MORE)).toBe(0);
    expect(await listOwedKinds(subscriber.stand.buyer.id)).toEqual([]);
    expect(await readRow(subscriber.stand)).toMatchObject({
      ...RENEWS_NO_MORE,
      status: "ACTIVE",
      currentPeriodEnd: ENDS_AT,
    });
  });
});

describe("an end that moved back after its reminder", () => {
  it("is told of as another end, once", async () => {
    const { stand, subscription } = await createSubscriber(ids, {
      ...RUNNING,
      subscription: RENEWS_NO_MORE,
    });
    const endsSooner = after(ENDS_AT, -MS_PER_DAY);

    expect(await remindOfEnds(PURCHASE_NOW)).toBe(1);

    await cleanupRaw.subscription.update({
      where: { id: subscription.id },
      data: { currentPeriodEnd: endsSooner },
    });

    expect(await remindOfEnds(PURCHASE_NOW)).toBe(1);
    expect(await remindOfEnds(PURCHASE_NOW)).toBe(0);
    expect((await listOwedEmails(stand.buyer.id)).map(({ eventKey }) => eventKey).sort()).toEqual(
      [endsSooner, ENDS_AT].map((end) => `ends-soon:${subscription.id}:${end.toISOString()}`),
    );
  });
});

describe("more periods that end than one run tells of", () => {
  it(
    "are told of by the next run, and nobody is told twice",
    async () => {
      const stand = await createPurchaseStand(ids);
      const crowd = await createDueCrowd(
        ids,
        stand,
        Array.from({ length: TOLD_A_RUN + 1 }, () => ENDS_AT),
        stand.onSale.price.amountCents,
      );

      await cleanupRaw.subscription.updateMany({
        where: { userId: { in: crowd } },
        data: RENEWS_NO_MORE,
      });

      expect(await remindOfEnds(PURCHASE_NOW)).toBe(TOLD_A_RUN);
      expect(await remindOfEnds(PURCHASE_NOW)).toBe(1);
      expect(await remindOfEnds(PURCHASE_NOW)).toBe(0);
      expect(
        await cleanupRaw.billingEmail.count({ where: { subscription: { userId: { in: crowd } } } }),
      ).toBe(TOLD_A_RUN + 1);
    },
    CROWD_TIMEOUT_MS,
  );
});

describe("a closed program", () => {
  const programClosedLines = () =>
    observers.linesOf("billing.renewal.program_closed").map(({ level }) => level);

  it("is logged once by the notice", async () => {
    const subscriber = await createSubscriber(ids, RUNNING);

    await archiveProgram(subscriber);
    await tellClosedPrograms(PURCHASE_NOW);
    await tellClosedPrograms(PURCHASE_NOW);

    expect(programClosedLines()).toEqual(["info"]);
  });

  it("of a deleted athlete brings no email and no line when a charge finds it", async () => {
    const subscriber = await createSubscriber(ids);
    const { buyer, onSale } = subscriber.stand;

    await archiveProgram(subscriber);
    await cleanupRaw.user.update({ where: { id: buyer.id }, data: { deletedAt: PURCHASE_NOW } });

    expect(
      await claimRenewal({ userId: buyer.id, productId: onSale.product.id, now: PURCHASE_NOW }),
    ).toEqual({ kind: "not-charged", reason: "ATHLETE_DELETED" });
    expect(await listOwedKinds(buyer.id)).toEqual([]);
    expect(programClosedLines()).toEqual([]);
  });
});
