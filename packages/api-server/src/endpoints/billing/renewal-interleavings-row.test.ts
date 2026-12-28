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
  renew,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { failInvoice, payInvoice, refundInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { MS_PER_HOUR, MS_PER_SECOND, type PurchaseStand } from "../../test/purchase-stand";
import { createSubscriber, NEXT_PERIOD_END, PERIOD_END } from "../../test/renewal-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const HOURS_OF_TWO_DAYS = 48;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const cancel = async ({ buyer, clock }: PurchaseStand, subscriptionId: string): Promise<void> => {
  await createBillingSubscriptionApi({ now: clock.now }).cancel(buyer.id, subscriptionId);
};

const expectNoChargeForTwoDays = async (stand: PurchaseStand): Promise<void> => {
  payCharges(stand);

  expect(await renew(stand)).toEqual({ kind: "NOT_CHARGED", reason: "NOT_DUE" });
  await runHourly(stand, HOURS_OF_TWO_DAYS);
  expect(countCharges(stand)).toBe(0);
  expect(await listRenewals(stand)).toEqual([]);
};

describe("a charge and a cancel", () => {
  it.each<["due" | "in-grace"]>([["due"], ["in-grace"]])(
    "is not made after a cancel of a row that is %s",
    async (form) => {
      const { stand, subscription } = await createSubscriber(ids, { form });

      await cancel(stand, subscription.id);
      await expectNoChargeForTwoDays(stand);
    },
  );

  it("adds the period and keeps the cancel when it was paid before a cancel during the call", async () => {
    const { stand, subscription } = await createSubscriber(ids);

    stand.payment.hooks.onCharge = async (invoice) => {
      payInvoice(invoice, stand.clock.now());
      stand.clock.advance(MS_PER_SECOND);
      await cancel(stand, subscription.id);
    };

    expect(await renew(stand)).toEqual({ kind: "PAID" });
    expect(await readRow(stand)).toMatchObject({
      status: "CANCELED",
      currentPeriodEnd: NEXT_PERIOD_END,
      canceledAt: new Date(PERIOD_END.getTime() + MS_PER_SECOND),
      cardToken: null,
    });
    expect(await listRenewalPayments(stand)).toMatchObject([
      { periodStart: PERIOD_END, periodEnd: NEXT_PERIOD_END },
    ]);
  });

  it("keeps the cancel and takes no card when it is paid after a cancel during the call", async () => {
    const { stand, subscription } = await createSubscriber(ids);

    stand.payment.hooks.onCharge = async (invoice) => {
      await cancel(stand, subscription.id);
      stand.clock.advance(MS_PER_SECOND);
      payInvoice(invoice, stand.clock.now());
    };

    expect(await renew(stand)).toEqual({ kind: "PAID" });
    expect(await readRow(stand)).toMatchObject({
      status: "CANCELED",
      canceledAt: PERIOD_END,
      cardToken: null,
    });
    expect(await listRenewalPayments(stand)).toHaveLength(1);
  });

  it("closes its record and leaves the row alone when it is declined after a cancel", async () => {
    const { stand, subscription } = await createSubscriber(ids);
    const rows: unknown[] = [];

    stand.payment.hooks.onCharge = async (invoice) => {
      await cancel(stand, subscription.id);
      rows.push(await readRow(stand));
      failInvoice(invoice, stand.clock.now(), DECLINED_BY_BANK);
    };

    expect(await renew(stand)).toEqual({ kind: "DECLINED" });
    expect(await listRenewals(stand)).toMatchObject([
      { stage: "CLOSED", failureCode: DECLINED_BY_BANK },
    ]);
    expect([await readRow(stand)]).toEqual(rows);
  });

  it("leaves the paid period on the row when the cancel comes after it", async () => {
    const { stand, subscription } = await createSubscriber(ids);

    payCharges(stand);

    expect(await renew(stand)).toEqual({ kind: "PAID" });
    await cancel(stand, subscription.id);
    expect(await readRow(stand)).toMatchObject({
      status: "CANCELED",
      currentPeriodEnd: NEXT_PERIOD_END,
      cardToken: null,
    });
  });
});

describe("a charge and a refund", () => {
  it("takes the period back when the charge itself is refunded", async () => {
    const { stand } = await createSubscriber(ids);

    payCharges(stand);

    expect(await renew(stand)).toEqual({ kind: "PAID" });

    const invoice = stand.payment.invoiceFor((await listRenewals(stand))[0]?.id ?? "");

    stand.clock.advance(MS_PER_HOUR);
    refundInvoice(invoice, stand.clock.now());
    await stand.webhook.receive(stand.payment.tell(invoice));

    expect(await readRow(stand)).toMatchObject({
      status: "EXPIRED",
      autoRenew: false,
      currentPeriodEnd: stand.clock.now(),
      cardToken: null,
    });

    await runHourly(stand, HOURS_OF_TWO_DAYS);
    expect(countCharges(stand)).toBe(1);
  });

  it("is not made after a refund of the period that runs", async () => {
    const { stand, invoice } = await createSubscriber(ids, { form: "running" });

    refundInvoice(invoice, stand.clock.now());
    await stand.webhook.receive(stand.payment.tell(invoice));

    await expectNoChargeForTwoDays(stand);
  });

  it("gives its period without a renewal when the last payment is refunded during the call", async () => {
    const { stand, invoice: lastPayment } = await createSubscriber(ids);

    stand.payment.hooks.onCharge = async (invoice) => {
      payInvoice(invoice, stand.clock.now());
      refundInvoice(lastPayment, stand.clock.now());
      await stand.webhook.receive(stand.payment.tell(lastPayment));
    };

    expect(await renew(stand)).toEqual({ kind: "PAID" });
    expect(await readRow(stand)).toMatchObject({ autoRenew: false, cardToken: null });
    expect(await listRenewalPayments(stand)).toMatchObject([{ periodEnd: NEXT_PERIOD_END }]);
  });

  it("leaves no access and no second charge when it is refunded before the reply", async () => {
    const { stand } = await createSubscriber(ids);

    stand.payment.hooks.onCharge = async (invoice) => refundInvoice(invoice, stand.clock.now());
    await renew(stand);

    expect(await readRow(stand)).toMatchObject({ autoRenew: false, cardToken: null });

    stand.clock.advance(MS_PER_HOUR);
    await runOf(stand);

    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED", autoRenew: false });
    expect(countCharges(stand)).toBe(1);
  });
});

describe("a charge and a deletion of the athlete during the call", () => {
  it("gives the paid period, keeps no card and renews no more", async () => {
    const { stand } = await createSubscriber(ids);

    stand.payment.hooks.onCharge = async (invoice) => {
      payInvoice(invoice, stand.clock.now());
      await cleanupRaw.user.update({
        where: { id: stand.buyer.id },
        data: { deletedAt: stand.clock.now() },
      });
    };

    expect(await renew(stand)).toEqual({ kind: "PAID" });
    expect(await readRow(stand)).toMatchObject({
      autoRenew: false,
      currentPeriodEnd: NEXT_PERIOD_END,
      cardToken: null,
    });
    expect(await listRenewalPayments(stand)).toHaveLength(1);
  });
});
