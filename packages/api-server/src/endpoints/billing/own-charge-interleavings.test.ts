import { type Purchase } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  DECLINED_BY_BANK,
  listRenewalPayments,
  listRenewals,
  payCharges,
  readRow,
  runHourly,
} from "../../test/billing-run-fixtures";
import { failInvoice, payInvoice, refundInvoice } from "../../test/fake-payment";
import {
  createInGrace,
  GRACE_ENDS_AT,
  GRACE_OPENED_AT,
  invoiceOfLastCharge,
  openConfirmation,
  PAID_ONWARDS_TO,
  periodOf,
  REPEAT_AT,
  retry,
  retryOutcome,
} from "../../test/own-charge-fixtures";
import { MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { type Subscriber } from "../../test/renewal-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const OWED_PERIOD = { periodStart: GRACE_OPENED_AT, periodEnd: PAID_ONWARDS_TO };
const HOURS_PAST_THE_GRACE = 50;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const NOT_IN_GRACE = {
  kind: "refused",
  statusCode: 409,
  code: "ALREADY_EXISTS",
  details: { reason: "NOT_IN_GRACE" },
};

const cancel = ({ stand, subscription }: Subscriber) =>
  createBillingSubscriptionApi({ now: stand.clock.now }).cancel(stand.buyer.id, subscription.id);

const refundLastPurchase = async ({ stand, invoice }: Subscriber): Promise<void> => {
  refundInvoice(invoice, stand.clock.now());
  await stand.webhook.receive(stand.payment.tell(invoice));
};

const paidPeriods = async (stand: PurchaseStand) =>
  (await listRenewalPayments(stand)).map(periodOf);

describe("a cancel beside an own attempt", () => {
  const expectCancelledAndPaidOnce = async (stand: PurchaseStand, isPaid: boolean) => {
    payCharges(stand);
    await runHourly(stand, HOURS_PAST_THE_GRACE);

    expect(countCharges(stand)).toBe(1);
    expect(await paidPeriods(stand)).toHaveLength(isPaid ? 1 : 0);
  };

  it.each([
    ["paid", true],
    ["declined", false],
  ])("holds at once, and the attempt is %s after it", async (_name, isPaid) => {
    const subscriber = await createInGrace(ids);
    const { stand } = subscriber;
    const statusesAtCancel: string[] = [];

    stand.payment.hooks.onCharge = async (invoice) => {
      await cancel(subscriber);
      statusesAtCancel.push((await readRow(stand)).status);
      stand.clock.advance(MS_PER_MINUTE);

      if (isPaid) {
        payInvoice(invoice, stand.clock.now());
      } else {
        failInvoice(invoice, stand.clock.now(), DECLINED_BY_BANK);
      }
    };

    expect(await retry(stand)).toEqual({ outcome: isPaid ? "PAID" : "DECLINED" });
    expect(statusesAtCancel).toEqual(["CANCELED"]);
    expect(await readRow(stand)).toMatchObject({
      status: "CANCELED",
      cardToken: null,
      ...(isPaid ? { nextChargeAt: null } : {}),
    });
    expect(await retryOutcome(stand)).toMatchObject(NOT_IN_GRACE);
    await expectCancelledAndPaidOnce(stand, isPaid);
  });

  it("gives the period of a page confirmed after it to the cancelled row", async () => {
    const subscriber = await createInGrace(ids);
    const { stand } = subscriber;

    await openConfirmation(stand);

    const invoice = await invoiceOfLastCharge(stand);

    stand.clock.advance(MS_PER_MINUTE);
    await cancel(subscriber);
    expect(await readRow(stand)).toMatchObject({ status: "CANCELED" });

    stand.clock.advance(MS_PER_MINUTE);
    payInvoice(invoice, stand.clock.now());
    await stand.webhook.receive(stand.payment.tell(invoice));

    const [period] = await paidPeriods(stand);

    expect(await readRow(stand)).toMatchObject({
      status: "CANCELED",
      currentPeriodEnd: period?.periodEnd,
      nextChargeAt: null,
      cardToken: null,
    });
    await expectCancelledAndPaidOnce(stand, true);
  });
});

const endOfCharge = ({ stage, failureCode, pageUrl, expiresAt }: Purchase) => ({
  stage,
  failureCode,
  pageUrl,
  expiresAt,
});

describe("a message about an own attempt", () => {
  it("is applied once when it comes before the reply, and again after it", async () => {
    const { stand } = await createInGrace(ids);

    stand.payment.hooks.onCharge = async (invoice) => {
      payInvoice(invoice, stand.clock.now());
      await stand.webhook.receive(stand.payment.tell(invoice));
    };

    expect(await retry(stand)).toEqual({ outcome: "PAID" });

    const row = await readRow(stand);

    stand.clock.advance(MS_PER_MINUTE);
    await stand.webhook.receive(stand.payment.tell(await invoiceOfLastCharge(stand)));

    expect(await paidPeriods(stand)).toEqual([OWED_PERIOD]);
    expect(await readRow(stand)).toEqual(row);
  });

  it("closes it once when it tells of the decline before the reply", async () => {
    const { stand } = await createInGrace(ids);

    stand.payment.hooks.onCharge = async (invoice) => {
      failInvoice(invoice, stand.clock.now(), DECLINED_BY_BANK);
      await stand.webhook.receive(stand.payment.tell(invoice));
    };

    expect(await retry(stand)).toEqual({ outcome: "DECLINED" });
    expect(await listRenewals(stand)).toMatchObject([
      { stage: "CLOSED", failureCode: DECLINED_BY_BANK },
    ]);
    expect(await readRow(stand)).toMatchObject({
      status: "PAST_DUE",
      graceEndsAt: GRACE_ENDS_AT,
      nextChargeAt: REPEAT_AT,
    });
  });

  it("closes it for good when it tells of the decline before a reply that wants a confirmation", async () => {
    const { stand } = await createInGrace(ids);
    const { payment, clock } = stand;
    const closed: Purchase[] = [];

    payment.hooks.onCharge = async (invoice) => {
      failInvoice(invoice, clock.now(), DECLINED_BY_BANK);
      await stand.webhook.receive(payment.tell(invoice));
      closed.push(...(await listRenewals(stand)));
      invoice.status = "PROCESSING";
      payment.hooks.beforeFetch = async (asked) =>
        failInvoice(asked, clock.now(), DECLINED_BY_BANK);

      return { challengeUrl: invoice.pageUrl };
    };

    expect(await retry(stand)).toEqual({ outcome: "DECLINED" });
    expect(closed).toMatchObject([
      { stage: "CLOSED", failureCode: DECLINED_BY_BANK, pageUrl: null },
    ]);
    expect((await listRenewals(stand)).map(endOfCharge)).toEqual(closed.map(endOfCharge));
    expect(countCharges(stand)).toBe(1);
    expect(await readRow(stand)).toMatchObject({
      status: "PAST_DUE",
      graceEndsAt: GRACE_ENDS_AT,
      nextChargeAt: REPEAT_AT,
    });
  });
});

describe("a full refund of the last payment beside an own attempt", () => {
  it.each([
    ["paid", true],
    ["declined", false],
  ])("lets the attempt be %s once and no further charge through", async (_name, isPaid) => {
    const subscriber = await createInGrace(ids);
    const { stand } = subscriber;

    stand.payment.hooks.onCharge = async (invoice) => {
      await refundLastPurchase(subscriber);

      if (isPaid) {
        payInvoice(invoice, stand.clock.now());
      } else {
        failInvoice(invoice, stand.clock.now(), DECLINED_BY_BANK);
      }
    };

    expect(await retry(stand)).toEqual({ outcome: isPaid ? "PAID" : "DECLINED" });
    expect(await readRow(stand)).toMatchObject({ autoRenew: false, cardToken: null });
    expect(await retryOutcome(stand)).toMatchObject(NOT_IN_GRACE);

    payCharges(stand);
    await runHourly(stand, HOURS_PAST_THE_GRACE);

    expect(countCharges(stand)).toBe(1);
    expect(await paidPeriods(stand)).toHaveLength(isPaid ? 1 : 0);
  });
});
