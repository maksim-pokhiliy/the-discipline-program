import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  CONFIGURATION_REFUSALS,
  countCharges,
  errorEventsOf,
  failCharges,
  failReads,
  listRenewals,
  readRow,
  renew,
  UNREADABLE_ANSWER,
  withoutPause,
} from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { MS_PER_DAY, MS_PER_HOUR, MS_PER_MINUTE } from "../../test/purchase-stand";
import {
  after,
  createInvoicedRenewal,
  createSecondCover,
  createSubscriber,
  REPEAT_MS,
  type RowForm,
} from "../../test/renewal-fixtures";
import { settleByRead } from "../../test/settlement-doors";
import { readSubscription } from "../../test/storefront-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const SOON_MS = 30 * MS_PER_MINUTE;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const FORMS: RowForm[] = ["due", "in-grace"];

describe("an unreadable invoice of the card", () => {
  it.each(FORMS)("decides nothing and is looked at a day later: %s", async (form) => {
    const { stand, purchase } = await createSubscriber(ids, {
      form,
      subscription: { cardToken: null },
    });
    const before = await readRow(stand);
    const [, toError] = UNREADABLE_ANSWER;

    failReads(stand, await toError());

    const attempts = await Promise.all([renew(stand), renew(stand)]);

    expect(attempts).toContainEqual({ kind: "NOT_CHARGED", reason: "NO_ANSWER_ABOUT_CARD" });

    const row = await readRow(stand);

    expect(withoutPause(row)).toEqual(withoutPause(before));
    expect(row.nextChargeAt).toEqual(after(stand.clock.now(), MS_PER_DAY));
    expect(await listRenewals(stand)).toEqual([]);
    expect(errorEventsOf(observers)).toEqual(["billing.renewal.card_unreadable"]);
    expect(observers.linesOf("billing.renewal.card_unreadable")).toMatchObject([
      { data: { purchaseId: purchase.id, userId: stand.buyer.id } },
    ]);
  });
});

describe("a charge refused for our token", () => {
  it.each(
    CONFIGURATION_REFUSALS.flatMap(([name, toError]) => [
      { name, toError, form: "in-grace" as const, pauseMs: SOON_MS },
      { name, toError, form: "due" as const, pauseMs: REPEAT_MS },
    ]),
  )("is repeated at its own time: $name, $form", async ({ toError, form, pauseMs }) => {
    const { stand } = await createSubscriber(ids, { form });
    const before = await readRow(stand);

    failCharges(stand, await toError());

    expect(await renew(stand)).toEqual({ kind: "NOT_TAKEN" });

    const row = await readRow(stand);

    expect(withoutPause(row)).toEqual(withoutPause(before));
    expect(row.nextChargeAt).toEqual(after(stand.clock.now(), pauseMs));
    expect(countCharges(stand)).toBe(1);
  });
});

describe("a cancel after the end of the grace", () => {
  it.each(["stored", "not stored yet"])("holds against a repeat found later: %s", async (end) => {
    const { stand, subscription } = await createSubscriber(ids, { form: "in-grace" });
    const { purchase, invoice } = await createInvoicedRenewal(stand);
    const { graceEndsAt } = subscription;

    if (graceEndsAt === null) {
      throw new Error("the subscriber has no grace");
    }

    payInvoice(invoice, after(stand.clock.now(), MS_PER_MINUTE));
    stand.clock.set(after(graceEndsAt, MS_PER_HOUR));

    if (end === "stored") {
      await cleanupRaw.subscription.update({
        where: { id: subscription.id },
        data: { status: "EXPIRED", endedAt: graceEndsAt, graceEndsAt: null, cardToken: null },
      });
    }

    const canceledAt = stand.clock.now();

    await createBillingSubscriptionApi({ now: stand.clock.now }).cancel(
      stand.buyer.id,
      subscription.id,
    );
    expect(await readSubscription(subscription.id)).toMatchObject({
      status: "EXPIRED",
      canceledAt,
      endedAt: graceEndsAt,
    });

    await settleByRead(stand, { purchase, invoice });

    const row = await readSubscription(subscription.id);

    expect(row).toMatchObject({ status: "CANCELED", canceledAt, cardToken: null });
    expect(row.currentPeriodEnd > subscription.currentPeriodEnd).toBe(true);
  });
});

const COVERS = (["JOIN", "COPY"] as const).flatMap((delivery) => [
  { delivery, name: "over by its dates", isOpen: false },
  { delivery, name: "open", isOpen: true },
]);

describe("the program of a paid renewal that hangs on another subscription", () => {
  it.each(COVERS)("follows by $delivery only a closed one: $name", async ({ delivery, isOpen }) => {
    const { stand, subscription, enrollments } = await createSubscriber(ids, {
      form: "in-grace",
      onSale: { delivery },
    });
    const now = stand.clock.now();
    const other = await createSecondCover(
      ids,
      stand,
      { autoRenew: false, currentPeriodEnd: after(now, isOpen ? MS_PER_DAY : -MS_PER_HOUR) },
      { delivery },
    );
    const mine = { athleteId: stand.buyer.id };

    await cleanupRaw.planEnrollment.updateMany({
      where: mine,
      data: { subscriptionId: other.subscription.id, status: "PAUSED" },
    });

    const before = await cleanupRaw.planEnrollment.findMany({ where: mine });
    const charge = await createInvoicedRenewal(stand);

    payInvoice(charge.invoice, now);
    await settleByRead(stand, charge);

    expect(enrollments).toHaveLength(1);
    expect(await cleanupRaw.planEnrollment.findMany({ where: mine })).toEqual(
      isOpen
        ? before
        : before.map((one) => ({
            ...one,
            subscriptionId: subscription.id,
            updatedAt: expect.any(Date),
          })),
    );
  });

  it("stays without a subscription when the coach gave it by hand", async () => {
    const { stand } = await createSubscriber(ids, { form: "in-grace" });
    const mine = { athleteId: stand.buyer.id };

    await cleanupRaw.planEnrollment.updateMany({ where: mine, data: { subscriptionId: null } });

    const before = await cleanupRaw.planEnrollment.findMany({ where: mine });
    const charge = await createInvoicedRenewal(stand);

    payInvoice(charge.invoice, stand.clock.now());
    await settleByRead(stand, charge);

    expect(await cleanupRaw.planEnrollment.findMany({ where: mine })).toEqual(before);
  });
});
