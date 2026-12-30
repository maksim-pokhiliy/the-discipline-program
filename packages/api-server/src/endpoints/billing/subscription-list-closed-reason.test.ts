import { type Prisma } from "@prisma/client";
import { afterEach, describe, expect, it } from "vitest";

import {
  type AthleteSubscription,
  SubscriptionClosedReason,
} from "@repo/contracts/billing/subscription";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { invoiceStateOf, refundInvoice } from "../../test/fake-payment";
import { changeProduct, createInGrace, endOfGraceOf } from "../../test/grace-fixtures";
import { MS_PER_DAY, MS_PER_SECOND, PURCHASE_NOW } from "../../test/purchase-stand";
import {
  after,
  createSubscriber,
  type RenewingOptions,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { readSubscription } from "../../test/storefront-fixtures";

import { recordPayment } from "./payment-record";
import { claimRenewal } from "./renewal-claim";
import { createBillingSubscriptionApi } from "./subscription";
import { endDueSubscriptions } from "./subscription-end";

const END = PURCHASE_NOW;
const DAY_BEFORE_THE_END = after(END, -MS_PER_DAY);
const TWO_DAYS_BEFORE_THE_END = after(END, -2 * MS_PER_DAY);

let ids = createBillingFixtureIds();

afterEach(async () => {
  await cleanupBillingFixtures(ids);
  ids = createBillingFixtureIds();
});

type Told = Pick<AthleteSubscription, "isAccessOpen" | "closedReason">;

const listAt = async ({ stand }: Subscriber, now: Date): Promise<Told[]> => {
  const { subscriptions } = await createBillingSubscriptionApi({ now: () => now }).list(
    stand.buyer.id,
  );

  return subscriptions.map(({ isAccessOpen, closedReason }) => ({ isAccessOpen, closedReason }));
};

const OPEN: Told = { isAccessOpen: true, closedReason: null };

const closedBy = (closedReason: SubscriptionClosedReason): Told => ({
  isAccessOpen: false,
  closedReason,
});

type Lapse = { name: string; row: RenewingOptions; reason: SubscriptionClosedReason };

const oneOff = (
  provider: Prisma.SubscriptionUncheckedCreateInput["provider"],
): RenewingOptions => ({
  form: "running",
  endsAt: END,
  subscription: { provider, autoRenew: false },
});

const PAID_ONE_OFF: Lapse = {
  name: "a paid period that does not renew",
  row: oneOff("MONOBANK"),
  reason: SubscriptionClosedReason.PERIOD_ENDED,
};

const PAST_GRACE: Lapse = {
  name: "a charge that failed and its grace",
  row: {
    form: "in-grace",
    endsAt: TWO_DAYS_BEFORE_THE_END,
    subscription: { graceEndsAt: END },
  },
  reason: SubscriptionClosedReason.PAYMENT_FAILED,
};

const CANCELED: Lapse = {
  name: "a period that he cancelled",
  row: { form: "cancelled", endsAt: END, subscription: { canceledAt: DAY_BEFORE_THE_END } },
  reason: SubscriptionClosedReason.CANCELED,
};

const GRANTED: Lapse[] = [
  {
    name: "a period given by hand",
    row: oneOff("MANUAL"),
    reason: SubscriptionClosedReason.PERIOD_ENDED,
  },
  {
    name: "a period given free",
    row: oneOff("FREE"),
    reason: SubscriptionClosedReason.PERIOD_ENDED,
  },
];

const refundInFull = async ({ purchase, invoice }: Subscriber, now: Date): Promise<void> => {
  refundInvoice(invoice, now);
  await recordPayment({ purchaseId: purchase.id, state: invoiceStateOf(invoice), now });
};

const closeProgram = async (subscriber: Subscriber, now: Date): Promise<void> => {
  const { buyer, onSale } = subscriber.stand;

  await changeProduct({ deletedAt: DAY_BEFORE_THE_END })(subscriber);
  await claimRenewal({ userId: buyer.id, productId: onSale.product.id, now });

  expect(await readSubscription(subscriber.subscription.id)).toMatchObject({ autoRenew: false });
};

describe("the reason of a closed subscription in my list", () => {
  it.each([PAID_ONE_OFF, PAST_GRACE, CANCELED])(
    "comes at the instant the access closes: the end of $name",
    async ({ row, reason }) => {
      const subscriber = await createSubscriber(ids, row);

      expect({
        aSecondBefore: await listAt(subscriber, after(END, -MS_PER_SECOND)),
        atTheEnd: await listAt(subscriber, END),
        aSecondAfter: await listAt(subscriber, after(END, MS_PER_SECOND)),
      }).toEqual({
        aSecondBefore: [OPEN],
        atTheEnd: [closedBy(reason)],
        aSecondAfter: [closedBy(reason)],
      });
    },
  );

  it.each([PAID_ONE_OFF, PAST_GRACE, CANCELED, ...GRANTED])(
    "is the same before and after the run has written the end of $name",
    async ({ row, reason }) => {
      const subscriber = await createSubscriber(ids, row);
      const now = after(END, MS_PER_DAY);

      const beforeTheRun = await listAt(subscriber, now);

      expect(await endDueSubscriptions(now)).toBe(1);

      expect({ beforeTheRun, afterTheRun: await listAt(subscriber, now) }).toEqual({
        beforeTheRun: [closedBy(reason)],
        afterTheRun: [closedBy(reason)],
      });
    },
  );
});

describe("the reason after a full refund that leaves no day", () => {
  it("is the end of the period when the refund closed a running one at once", async () => {
    const subscriber = await createSubscriber(ids, { form: "running" });
    const beforeTheRefund = await listAt(subscriber, PURCHASE_NOW);

    await refundInFull(subscriber, PURCHASE_NOW);

    expect({
      afterTheRefund: await listAt(subscriber, PURCHASE_NOW),
      beforeTheRefund,
    }).toEqual({
      afterTheRefund: [closedBy(SubscriptionClosedReason.PERIOD_ENDED)],
      beforeTheRefund: [OPEN],
    });
  });

  it("is the end of the period when the refund came in the grace", async () => {
    const subscriber = await createInGrace(ids);

    await refundInFull(subscriber, PURCHASE_NOW);

    expect(await listAt(subscriber, PURCHASE_NOW)).toEqual([
      closedBy(SubscriptionClosedReason.PERIOD_ENDED),
    ]);
  });

  it("is his cancel when he had cancelled before", async () => {
    const subscriber = await createSubscriber(ids, { form: "cancelled" });

    await refundInFull(subscriber, PURCHASE_NOW);

    expect(await listAt(subscriber, PURCHASE_NOW)).toEqual([
      closedBy(SubscriptionClosedReason.CANCELED),
    ]);
  });
});

describe("the reason after the program was closed for good", () => {
  it("is the end of the period when the renewal stopped there", async () => {
    const subscriber = await createSubscriber(ids, { form: "due" });

    await closeProgram(subscriber, END);

    expect(await listAt(subscriber, END)).toEqual([
      closedBy(SubscriptionClosedReason.PERIOD_ENDED),
    ]);
  });

  it("is the end of the period, once the grace it was closed in is over", async () => {
    const subscriber = await createInGrace(ids);
    const graceEnd = endOfGraceOf(subscriber.subscription);

    await closeProgram(subscriber, PURCHASE_NOW);

    expect({
      atTheEndOfTheGrace: await listAt(subscriber, graceEnd),
      inTheGrace: await listAt(subscriber, after(graceEnd, -1)),
    }).toEqual({
      atTheEndOfTheGrace: [closedBy(SubscriptionClosedReason.PERIOD_ENDED)],
      inTheGrace: [OPEN],
    });
  });
});
