import {
  type BillingWebhookEvent,
  type PlanEnrollment,
  type Prisma,
  type Purchase,
  PurchaseStage,
  type Subscription,
  type Transaction,
  TransactionKind,
} from "@prisma/client";

import { Currency } from "@repo/contracts/common";

import type { StoredCard } from "../infrastructure/payment/port";

import {
  type BillingFixtureIds,
  createTestSubscription,
  createTestTransaction,
} from "./billing-helpers";
import { type LedgerInvoice, payInvoice } from "./fake-payment";
import { cleanupRaw } from "./helpers";
import type { PurchaseStand } from "./purchase-stand";
import { createTestPurchase, type ProductOnSale } from "./storefront-fixtures";

export const PAID_AT = new Date("2027-03-10T12:05:00.000Z");
export const PAID_PERIOD_END = new Date("2027-04-07T11:05:00.000Z");
export const CARD_TOKEN = "synthetic-card-token-01";

const PLATFORM_URL = "https://platform.example.test";

type PurchaseOverrides = Partial<Prisma.PurchaseUncheckedCreateInput>;
type SubscriptionOverrides = Partial<
  Omit<Prisma.SubscriptionUncheckedCreateInput, "userId" | "productId">
>;

export type InvoicedPurchase = { purchase: Purchase; invoice: LedgerInvoice };

export type AppliedPurchase = InvoicedPurchase & {
  subscription: Subscription;
  transaction: Transaction;
};

export const storedCardOf = (walletId: string, cardToken = CARD_TOKEN): StoredCard => ({
  status: "STORED",
  walletId,
  cardToken,
  maskedPan: null,
  paymentSystem: null,
});

export const createInvoicedPurchase = async (
  { payment, clock, buyer, onSale }: PurchaseStand,
  overrides: PurchaseOverrides = {},
): Promise<InvoicedPurchase> => {
  const purchase = await createTestPurchase(buyer.id, onSale, clock.now(), {
    stage: PurchaseStage.OPEN,
    ...overrides,
  });
  const invoice = payment.addInvoice({
    amountCents: purchase.amountCents,
    currency: Currency.UAH,
    reference: purchase.id,
    description: onSale.product.title,
    basketLine: { name: onSale.product.title, code: onSale.product.id },
    redirectUrl: `${PLATFORM_URL}/billing/return`,
    webhookUrl: `${PLATFORM_URL}/api/billing/monobank/webhook`,
    storeCard: purchase.autoRenew ? { walletId: buyer.id } : null,
  });
  const isUnanswered = purchase.stage === "CLAIMED" || purchase.stage === "UNCONFIRMED";

  return {
    invoice,
    purchase: isUnanswered
      ? purchase
      : await cleanupRaw.purchase.update({
          where: { id: purchase.id },
          data: { providerRef: invoice.providerRef, pageUrl: invoice.pageUrl },
        }),
  };
};

type PaidPeriod = { paidAt: Date; periodStart: Date; periodEnd: Date };

export const createAppliedPayment = async (
  stand: PurchaseStand,
  subscriptionId: string,
  { paidAt, periodStart, periodEnd }: PaidPeriod,
  overrides: PurchaseOverrides = {},
): Promise<InvoicedPurchase & { transaction: Transaction }> => {
  const { purchase, invoice } = await createInvoicedPurchase(stand, {
    createdAt: paidAt,
    stage: PurchaseStage.PAID,
    ...overrides,
  });

  payInvoice(invoice, paidAt);

  const transaction = await createTestTransaction(purchase.userId, {
    subscriptionId,
    kind: purchase.autoRenew ? TransactionKind.INITIAL : TransactionKind.ONE_OFF,
    amountCents: purchase.amountCents,
    providerTxId: invoice.providerRef,
    idempotencyKey: `monobank:${invoice.providerRef}:payment`,
    paidAt,
    periodStart,
    periodEnd,
  });

  return { purchase, invoice, transaction };
};

const FIRST_PERIOD: PaidPeriod = {
  paidAt: PAID_AT,
  periodStart: PAID_AT,
  periodEnd: PAID_PERIOD_END,
};

export const createAppliedPurchase = async (
  stand: PurchaseStand,
  {
    period = FIRST_PERIOD,
    subscription = {},
    purchase = {},
  }: {
    period?: PaidPeriod;
    subscription?: SubscriptionOverrides;
    purchase?: PurchaseOverrides;
  } = {},
): Promise<AppliedPurchase> => {
  const { buyer, onSale } = stand;
  const row = await createTestSubscription(buyer.id, onSale.product.id, {
    provider: "MONOBANK",
    priceId: onSale.price.id,
    autoRenew: purchase.autoRenew ?? false,
    currentPeriodStart: period.periodStart,
    currentPeriodEnd: period.periodEnd,
    ...subscription,
  });

  return {
    ...(await createAppliedPayment(stand, row.id, period, purchase)),
    subscription: row,
  };
};

export const readSubscriptionTo = (
  userId: string,
  { product }: Pick<ProductOnSale, "product">,
): Promise<Subscription | null> =>
  cleanupRaw.subscription.findUnique({
    where: { userId_productId: { userId, productId: product.id } },
  });

export const listTransactions = (userId: string): Promise<Transaction[]> =>
  cleanupRaw.transaction.findMany({
    where: { userId },
    orderBy: [{ kind: "asc" }, { paidAt: "asc" }, { id: "asc" }],
  });

export const listLiveEnrollments = (athleteId: string): Promise<PlanEnrollment[]> =>
  cleanupRaw.planEnrollment.findMany({
    where: { athleteId, deletedAt: null },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

export const readEnrollmentIn = (
  athleteId: string,
  planId: string,
): Promise<PlanEnrollment | null> =>
  cleanupRaw.planEnrollment.findFirst({ where: { athleteId, planId, deletedAt: null } });

export const listCoachesOf = async (athleteId: string): Promise<string[]> => {
  const assignments = await cleanupRaw.coachAthleteAssignment.findMany({
    where: { athleteId },
    select: { coach: { select: { userId: true } } },
  });

  return assignments.map(({ coach }) => coach.userId).sort();
};

export const listEventsOf = async (
  ids: BillingFixtureIds,
  { providerRef }: Pick<LedgerInvoice, "providerRef">,
): Promise<BillingWebhookEvent[]> => {
  const events = await cleanupRaw.billingWebhookEvent.findMany({
    where: { payload: { path: ["invoiceId"], equals: providerRef } },
    orderBy: [{ receivedAt: "asc" }, { id: "asc" }],
  });

  ids.webhookEventIds.push(...events.map(({ id }) => id));

  return events;
};
