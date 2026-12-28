import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChargeStoredCardInput } from "../../infrastructure/payment/port";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  isOpenAt,
  listRenewals,
  payCharges,
  readRow,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { CARD_TOKEN, listLiveEnrollments, storedCardOf } from "../../test/payment-fixtures";
import { createPurchaseStand, openPage, type PurchaseStand } from "../../test/purchase-stand";
import {
  createSecondCover,
  createSubscriber,
  NEXT_PERIOD_END,
  PERIOD_END,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { createPlanOnSale, readPurchase } from "../../test/storefront-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const HOURS_OF_THREE_DAYS = 72;
const HOURS_OF_EIGHT_DAYS = 192;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const captureCharges = (stand: PurchaseStand): ChargeStoredCardInput[] => {
  const inputs: ChargeStoredCardInput[] = [];

  payCharges(stand);
  stand.payment.hooks.beforeCharge = async (input) => {
    inputs.push(input);
  };

  return inputs;
};

const planOf = ({ stand }: Subscriber): string => stand.onSale.plans[0]?.id ?? "";
const copyOf = ({ enrollments }: Subscriber): string => enrollments[0]?.planId ?? "";

const archivePlan = (id: string) =>
  cleanupRaw.trainingPlan.update({ where: { id }, data: { status: "ARCHIVED" } });

type Change = (subscriber: Subscriber) => Promise<unknown>;

const changeProduct =
  (data: { isActive?: boolean; deletedAt?: Date }): Change =>
  ({ stand }) =>
    cleanupRaw.product.update({ where: { id: stand.onSale.product.id }, data });

const changeEnrollment =
  (data: { status?: "PAUSED" | "REMOVED"; deletedAt?: Date }): Change =>
  ({ subscription }) =>
    cleanupRaw.planEnrollment.updateMany({ where: { subscriptionId: subscription.id }, data });

describe("a program bought with auto-renewal", () => {
  it("is charged to the card of that purchase when its period ends", async () => {
    const stand = await createPurchaseStand(ids);
    const { invoice } = await openPage(stand, true);

    payInvoice(invoice, stand.clock.now(), storedCardOf(stand.buyer.id));
    await stand.webhook.receive(stand.payment.tell(invoice));

    const { currentPeriodEnd } = await readRow(stand);
    const inputs = captureCharges(stand);

    stand.clock.set(currentPeriodEnd);
    await runOf(stand);

    expect(inputs).toMatchObject([
      { cardToken: CARD_TOKEN, amountCents: stand.onSale.price.amountCents },
    ]);
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      autoRenew: true,
      currentPeriodStart: currentPeriodEnd,
    });
  });
});

describe("a subscription that is still charged", () => {
  it.each<[string, "JOIN" | "COPY", Change]>([
    ["its product is off sale", "JOIN", changeProduct({ isActive: false })],
    [
      "its price row was edited in place",
      "JOIN",
      ({ stand }) =>
        cleanupRaw.price.update({
          where: { id: stand.onSale.price.id },
          data: { amountCents: 999_900, periodCount: 1, periodUnit: "MONTH", isActive: false },
        }),
    ],
    ["the template of its personal copy is archived", "COPY", (sold) => archivePlan(planOf(sold))],
    ["the coach paused the athlete", "JOIN", changeEnrollment({ status: "PAUSED" })],
  ])("pays the terms it was sold for although %s", async (_name, delivery, change) => {
    const subscriber = await createSubscriber(ids, { onSale: { delivery } });
    const { stand, purchase } = subscriber;
    const inputs = captureCharges(stand);

    await change(subscriber);
    await runOf(stand);

    expect(inputs).toMatchObject([{ amountCents: purchase.amountCents }]);
    expect(await listRenewals(stand)).toMatchObject([
      {
        stage: "PAID",
        amountCents: purchase.amountCents,
        periodCount: purchase.periodCount,
        periodUnit: purchase.periodUnit,
      },
    ]);
    expect(await readRow(stand)).toMatchObject({
      currentPeriodStart: PERIOD_END,
      currentPeriodEnd: NEXT_PERIOD_END,
    });
  });
});

describe("a subscription that is not charged any more", () => {
  const CLOSED: [string, "JOIN" | "COPY", Change][] = [
    ["its product was deleted", "JOIN", changeProduct({ deletedAt: PERIOD_END })],
    [
      "its product has no program left",
      "JOIN",
      ({ stand }) =>
        cleanupRaw.productPlan.deleteMany({ where: { productId: stand.onSale.product.id } }),
    ],
    ["one of its two programs was archived", "JOIN", (sold) => archivePlan(planOf(sold))],
    ["the athlete's own copy was archived", "COPY", (sold) => archivePlan(copyOf(sold))],
    ["the coach removed the athlete", "JOIN", changeEnrollment({ status: "REMOVED" })],
    ["the athlete's enrollment was deleted", "JOIN", changeEnrollment({ deletedAt: PERIOD_END })],
    [
      "the athlete was deleted",
      "JOIN",
      ({ stand }) =>
        cleanupRaw.user.update({ where: { id: stand.buyer.id }, data: { deletedAt: PERIOD_END } }),
    ],
  ];

  it.each(CLOSED)("ends at the end of its period because %s", async (_name, delivery, change) => {
    const plans = [await createPlanOnSale(ids), await createPlanOnSale(ids)];
    const subscriber = await createSubscriber(ids, { onSale: { delivery, plans } });
    const { stand } = subscriber;

    payCharges(stand);
    await change(subscriber);
    await runHourly(stand, 2);

    expect(countCharges(stand)).toBe(0);
    expect(await listRenewals(stand)).toEqual([]);
    expect(await readRow(stand)).toMatchObject({
      status: "EXPIRED",
      autoRenew: false,
      endedAt: PERIOD_END,
      graceEndsAt: null,
      cardToken: null,
    });
  });
});

describe("a subscriber who cancels twice around a payment that nobody told us of", () => {
  it("gets the period, stays cancelled and leaves no card", async () => {
    const { stand, subscription } = await createSubscriber(ids, { form: "cancelled" });
    const { invoice, purchase } = await openPage(stand, true);

    payInvoice(invoice, stand.clock.now(), storedCardOf(stand.buyer.id));
    stand.clock.advance(1);

    const canceledAt = stand.clock.now();

    await createBillingSubscriptionApi({ now: stand.clock.now }).cancel(
      stand.buyer.id,
      subscription.id,
    );
    await runHourly(stand, 2);

    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "PAID" });
    expect(await readRow(stand)).toMatchObject({ status: "CANCELED", canceledAt, cardToken: null });
    expect((await readRow(stand)).currentPeriodEnd > subscription.currentPeriodEnd).toBe(true);
  });
});

describe("two subscriptions over one program", () => {
  const expectCoveredBy = async (stand: PurchaseStand, subscriptionId: string): Promise<void> => {
    const row = await cleanupRaw.subscription.findUniqueOrThrow({ where: { id: subscriptionId } });

    expect(await listLiveEnrollments(stand.buyer.id)).toMatchObject([
      { planId: stand.onSale.plans[0]?.id, subscriptionId },
    ]);
    expect(isOpenAt(row, stand.clock.now())).toBe(true);
  };

  it("keep the program open when the one it hangs on ends", async () => {
    const { stand } = await createSubscriber(ids, {
      subscription: { autoRenew: false, cardToken: null },
    });
    const { subscription: other } = await createSecondCover(ids, stand);

    await runOf(stand);

    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED", endedAt: PERIOD_END });
    await expectCoveredBy(stand, other.id);
  });

  it("keep the program open when the one it hangs on is cancelled and then ends", async () => {
    const { stand, subscription } = await createSubscriber(ids, { form: "running" });
    const { subscription: other } = await createSecondCover(ids, stand);

    await createBillingSubscriptionApi({ now: stand.clock.now }).cancel(
      stand.buyer.id,
      subscription.id,
    );
    await runHourly(stand, HOURS_OF_EIGHT_DAYS);

    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED" });
    await expectCoveredBy(stand, other.id);
  });

  it("keep the program open when the renewal of the one it hangs on is never paid", async () => {
    const { stand } = await createSubscriber(ids, {
      form: "in-grace",
      subscription: { cardToken: null },
    });
    const { subscription: other } = await createSecondCover(ids, stand);

    await runHourly(stand, HOURS_OF_THREE_DAYS);

    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED" });
    await expectCoveredBy(stand, other.id);
  });
});
