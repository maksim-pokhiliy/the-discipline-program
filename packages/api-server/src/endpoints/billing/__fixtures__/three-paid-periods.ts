import { type Subscription, type Transaction } from "@prisma/client";

import { createTestSubscription } from "../../../test/billing-helpers";
import { invoiceStateOf, refundInvoice } from "../../../test/fake-payment";
import { cleanupRaw } from "../../../test/helpers";
import {
  createAppliedPayment,
  type InvoicedPurchase,
  readSubscriptionTo,
} from "../../../test/payment-fixtures";
import {
  MS_PER_DAY,
  MS_PER_MINUTE,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../../test/purchase-stand";
import { recordPayment } from "../payment-record";

export type Days = [start: number, end: number];
export type PaidPeriods = Record<"A" | "B" | "C", InvoicedPurchase>;

export const PERIODS: Record<keyof PaidPeriods, Days> = { A: [0, 4], B: [4, 8], C: [8, 12] };
export const LAST_DAY = 12;

export const day = (count: number): Date => new Date(PURCHASE_NOW.getTime() + count * MS_PER_DAY);

const dayOf = (instant: Date | null | undefined): number | null =>
  instant ? (instant.getTime() - PURCHASE_NOW.getTime()) / MS_PER_DAY : null;

export const createRow = (
  { buyer, onSale }: PurchaseStand,
  lastDay: number,
): Promise<Subscription> =>
  createTestSubscription(buyer.id, onSale.product.id, {
    provider: "MONOBANK",
    priceId: onSale.price.id,
    status: "ACTIVE",
    autoRenew: false,
    currentPeriodStart: day(0),
    currentPeriodEnd: day(lastDay),
  });

export const payPeriod = (stand: PurchaseStand, subscriptionId: string, [start, end]: Days) =>
  createAppliedPayment(stand, subscriptionId, {
    paidAt: day(0),
    periodStart: day(start),
    periodEnd: day(end),
  });

export const createThreePeriods = async (stand: PurchaseStand): Promise<PaidPeriods> => {
  const { id } = await createRow(stand, LAST_DAY);

  return {
    A: await payPeriod(stand, id, PERIODS.A),
    B: await payPeriod(stand, id, PERIODS.B),
    C: await payPeriod(stand, id, PERIODS.C),
  };
};

export const refundOn = async (
  { purchase, invoice }: InvoicedPurchase,
  dayOfRefund: number,
  returnedCents?: number,
): Promise<{ refundedAt: Date }> => {
  const now = day(dayOfRefund);
  const refundedAt = new Date(now.getTime() - MS_PER_MINUTE);

  refundInvoice(invoice, refundedAt, returnedCents);
  await recordPayment({ purchaseId: purchase.id, state: invoiceStateOf(invoice), now });

  return { refundedAt };
};

export const readRowOf = (
  { invoice }: InvoicedPurchase,
  kind: "ONE_OFF" | "REFUND",
): Promise<Transaction | null> =>
  cleanupRaw.transaction.findFirst({ where: { providerTxId: invoice.providerRef, kind } });

export const readDaysOf = async (
  paid: InvoicedPurchase,
  kind: "ONE_OFF" | "REFUND",
): Promise<[number | null, number | null]> => {
  const row = await readRowOf(paid, kind);

  return [dayOf(row?.periodStart), dayOf(row?.periodEnd)];
};

export const readPeriods = async (paid: PaidPeriods) => ({
  A: await readDaysOf(paid.A, "ONE_OFF"),
  B: await readDaysOf(paid.B, "ONE_OFF"),
  C: await readDaysOf(paid.C, "ONE_OFF"),
});

export const readEndDay = async ({ buyer, onSale }: PurchaseStand): Promise<number | null> =>
  dayOf((await readSubscriptionTo(buyer.id, onSale))?.currentPeriodEnd);
