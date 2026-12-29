import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  errorEventsOf,
  failReads,
  payCharges,
  readRow,
  renew,
  UNREADABLE_ANSWER,
} from "../../test/billing-run-fixtures";
import { holdTransaction, untilBlockedOrSettled } from "../../test/concurrency";
import { MS_PER_DAY, MS_PER_HOUR } from "../../test/purchase-stand";
import {
  after,
  createRenewalRecord,
  createSubscriber,
  PERIOD_END,
} from "../../test/renewal-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

describe("an unreadable invoice of the card", () => {
  it("puts the row off once and is one error when two attempts meet it at once", async () => {
    const { stand, purchase } = await createSubscriber(ids, { subscription: { cardToken: null } });
    const [, toError] = UNREADABLE_ANSWER;

    failReads(stand, await toError());

    const attempts = await Promise.all([renew(stand), renew(stand)]);

    expect(attempts).toContainEqual({ kind: "NOT_CHARGED", reason: "NO_ANSWER_ABOUT_CARD" });
    expect((await readRow(stand)).nextChargeAt).toEqual(after(stand.clock.now(), MS_PER_DAY));
    expect(errorEventsOf(observers)).toEqual(["billing.renewal.card_unreadable"]);
    expect(observers.linesOf("billing.renewal.card_unreadable")).toMatchObject([
      { data: { purchaseId: purchase.id, userId: stand.buyer.id } },
    ]);
  });
});

describe("a charge that a person has to end", () => {
  it.each([
    ["an hour", MS_PER_HOUR],
    ["forty days", 40 * MS_PER_DAY],
  ])("holds the next charge back when it is %s old", async (_name, ageMs) => {
    const { stand } = await createSubscriber(ids, { endsAt: after(PERIOD_END, -ageMs) });

    await createRenewalRecord(stand, { stage: "UNCONFIRMED", failureCode: "NO_ANSWER", ageMs });
    payCharges(stand);

    expect(await renew(stand)).toEqual({ kind: "NOT_CHARGED", reason: "HELD" });
    expect(countCharges(stand)).toBe(0);
    expect(errorEventsOf(observers)).toEqual(["billing.renewal.held"]);
  });
});

describe("a cancel of an ended row whose payment is applied between its reads", () => {
  it("cancels the row that the payment opened", async () => {
    const { stand, subscription } = await createSubscriber(ids, { form: "expired" });
    const { id } = await createRenewalRecord(stand, { ageMs: MS_PER_DAY });
    const now = stand.clock.now();
    const payment = await holdTransaction(async (tx) => {
      await tx.$executeRaw`LOCK TABLE app_purchases IN ACCESS EXCLUSIVE MODE`;
      await tx.purchase.update({ where: { id }, data: { stage: "PAID", deliveredAt: now } });
      await tx.subscription.update({
        where: { id: subscription.id },
        data: { status: "ACTIVE", endedAt: null, currentPeriodEnd: after(now, MS_PER_DAY) },
      });
    });
    const cancelling = createBillingSubscriptionApi({ now: stand.clock.now }).cancel(
      stand.buyer.id,
      subscription.id,
    );

    await untilBlockedOrSettled("app_purchases", cancelling);
    await payment.commit();

    expect(await cancelling).toMatchObject({ status: "CANCELED", canceledAt: now });
    expect(await readRow(stand)).toMatchObject({ status: "CANCELED", canceledAt: now });
  });
});
