import {
  type PlanEnrollment,
  type Prisma,
  type Purchase,
  PurchaseKind,
  PurchaseStage,
  type Subscription,
  type Transaction,
  TransactionKind,
} from "@prisma/client";

import { Currency } from "@repo/contracts/common";

import { encryptCardToken } from "../endpoints/billing/card-token-cipher";

import {
  type BillingFixtureIds,
  createTestSubscribedEnrollment,
  createTestTransaction,
} from "./billing-helpers";
import { type LedgerInvoice, payInvoice } from "./fake-payment";
import { cleanupRaw } from "./helpers";
import {
  type AppliedPurchase,
  CARD_TOKEN,
  createAppliedPurchase,
  type InvoicedPurchase,
} from "./payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  PURCHASE_NOW,
  type PurchaseStand,
} from "./purchase-stand";
import {
  createPaidSubscription,
  createPlanOnSale,
  createProductOnSale,
  createTestPurchase,
} from "./storefront-fixtures";

const PERIOD_DAYS = 28;
const WEEK_MS = 7 * MS_PER_DAY;
const WEBHOOK_URL = "https://platform.example.test/api/billing/monobank/webhook";

export const GRACE_MS = 2 * MS_PER_DAY;
export const REPEAT_MS = MS_PER_DAY;
export const CHARGE_LIFE_MS = MS_PER_DAY;

export const PERIOD_END = PURCHASE_NOW;
export const NEXT_PERIOD_END = new Date("2027-04-07T11:00:00.000Z");

export const after = (instant: Date, ms: number): Date => new Date(instant.getTime() + ms);

type SubscriptionOverrides = Partial<
  Omit<Prisma.SubscriptionUncheckedCreateInput, "userId" | "productId">
>;
type PurchaseOverrides = Partial<Prisma.PurchaseUncheckedCreateInput>;

export type RowForm = "running" | "due" | "in-grace" | "cancelled" | "expired";

type RowDates = Pick<
  Prisma.SubscriptionUncheckedCreateInput,
  "status" | "graceEndsAt" | "nextChargeAt" | "canceledAt" | "endedAt"
>;

const END_AFTER_NOW_MS: Record<RowForm, number> = {
  running: WEEK_MS,
  due: 0,
  "in-grace": -REPEAT_MS,
  cancelled: WEEK_MS,
  expired: -WEEK_MS,
};

const CARDLESS_FORMS: ReadonlySet<RowForm> = new Set(["cancelled", "expired"]);

const datesOf = (form: RowForm, endsAt: Date, now: Date): RowDates => {
  switch (form) {
    case "running":
    case "due":
      return { status: "ACTIVE" };
    case "in-grace":
      return {
        status: "PAST_DUE",
        graceEndsAt: after(endsAt, GRACE_MS),
        nextChargeAt: after(endsAt, REPEAT_MS),
      };
    case "cancelled":
      return { status: "CANCELED", canceledAt: after(now, -MS_PER_HOUR) };
    case "expired":
      return { status: "EXPIRED", endedAt: after(endsAt, GRACE_MS) };
  }
};

export type RenewingOptions = {
  form?: RowForm;
  endsAt?: Date;
  subscription?: SubscriptionOverrides;
  purchase?: PurchaseOverrides;
};

export const createRenewingSubscription = (
  stand: PurchaseStand,
  { form = "due", endsAt, subscription = {}, purchase = {} }: RenewingOptions = {},
): Promise<AppliedPurchase> => {
  const now = stand.clock.now();
  const periodEnd = endsAt ?? after(now, END_AFTER_NOW_MS[form]);
  const periodStart = after(periodEnd, -PERIOD_DAYS * MS_PER_DAY);

  return createAppliedPurchase(stand, {
    period: { paidAt: periodStart, periodStart, periodEnd },
    subscription: {
      autoRenew: true,
      cardToken: CARDLESS_FORMS.has(form) ? null : encryptCardToken(CARD_TOKEN, stand.buyer.id),
      ...datesOf(form, periodEnd, now),
      ...subscription,
    },
    purchase: { autoRenew: true, deliveredAt: periodStart, ...purchase },
  });
};

export const enrollSubscriber = async (
  ids: BillingFixtureIds,
  { buyer, onSale }: Pick<PurchaseStand, "buyer" | "onSale">,
  subscriptionId: string,
): Promise<PlanEnrollment[]> => {
  const bindings = await cleanupRaw.productPlan.findMany({
    where: { productId: onSale.product.id },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: { plan: true },
  });
  const enrollments: PlanEnrollment[] = [];

  for (const { delivery, plan } of bindings) {
    const { id: planId, creatorId } = delivery === "JOIN" ? plan : await createPlanOnSale(ids);
    const { id } = await createTestSubscribedEnrollment(
      planId,
      buyer.id,
      creatorId,
      subscriptionId,
    );

    enrollments.push(
      await cleanupRaw.planEnrollment.update({
        where: { id },
        data: { copiedFromPlanId: delivery === "JOIN" ? null : plan.id },
      }),
    );
  }

  return enrollments;
};

export type Subscriber = AppliedPurchase & {
  stand: PurchaseStand;
  enrollments: PlanEnrollment[];
};

type SubscriberOptions = RenewingOptions & {
  onSale?: Parameters<typeof createProductOnSale>[1];
};

export const createSubscriber = async (
  ids: BillingFixtureIds,
  { onSale, ...options }: SubscriberOptions = {},
): Promise<Subscriber> => {
  const stand = await createPurchaseStand(ids, await createProductOnSale(ids, onSale));
  const paid = await createRenewingSubscription(stand, options);

  return { ...paid, stand, enrollments: await enrollSubscriber(ids, stand, paid.subscription.id) };
};

export type SecondCover = { stand: PurchaseStand; subscription: Subscription };

export const createSecondCover = async (
  ids: BillingFixtureIds,
  stand: PurchaseStand,
  overrides: SubscriptionOverrides = {},
  options: Parameters<typeof createProductOnSale>[1] = {},
): Promise<SecondCover> => {
  const onSale = await createProductOnSale(ids, { plans: stand.onSale.plans, ...options });
  const now = stand.clock.now();

  return {
    stand: { ...stand, onSale },
    subscription: await createPaidSubscription(stand.buyer.id, onSale, {
      currentPeriodStart: after(now, -MS_PER_DAY),
      currentPeriodEnd: after(now, PERIOD_DAYS * MS_PER_DAY),
      ...overrides,
    }),
  };
};

type RenewalRecordOptions = {
  stage?: PurchaseStage;
  ageMs?: number;
  providerRef?: string | null;
  failureCode?: string | null;
  purchase?: PurchaseOverrides;
};

export const createRenewalRecord = (
  { buyer, onSale, clock }: Pick<PurchaseStand, "buyer" | "onSale" | "clock">,
  {
    stage = PurchaseStage.CLAIMED,
    ageMs = 0,
    providerRef = null,
    failureCode = null,
    purchase = {},
  }: RenewalRecordOptions = {},
): Promise<Purchase> => {
  const createdAt = after(clock.now(), -ageMs);

  return createTestPurchase(buyer.id, onSale, createdAt, {
    kind: PurchaseKind.RENEWAL,
    autoRenew: true,
    stage,
    providerRef,
    failureCode,
    expiresAt: after(createdAt, CHARGE_LIFE_MS),
    ...purchase,
  });
};

type InvoicedRenewalOptions = Omit<RenewalRecordOptions, "providerRef"> & { isRefStored?: boolean };

const chargeInvoiceOf = (
  { payment, onSale }: Pick<PurchaseStand, "payment" | "onSale">,
  { id, amountCents, createdAt }: Purchase,
): LedgerInvoice => {
  const { id: code, title } = onSale.product;
  const invoice = payment.addInvoice(
    {
      amountCents,
      currency: Currency.UAH,
      reference: id,
      description: title,
      basketLine: { name: title, code },
      redirectUrl: "",
      webhookUrl: WEBHOOK_URL,
      storeCard: null,
    },
    "PROCESSING",
  );

  invoice.facts = { ...invoice.facts, createdAt, modifiedAt: createdAt };

  return invoice;
};

export const createInvoicedRenewal = async (
  stand: PurchaseStand,
  { isRefStored = true, ...options }: InvoicedRenewalOptions = {},
): Promise<InvoicedPurchase> => {
  const purchase = await createRenewalRecord(stand, options);
  const invoice = chargeInvoiceOf(stand, purchase);

  return {
    invoice,
    purchase: isRefStored
      ? await cleanupRaw.purchase.update({
          where: { id: purchase.id },
          data: { providerRef: invoice.providerRef },
        })
      : purchase,
  };
};

export const createPaidRenewal = async (
  stand: PurchaseStand,
  subscriptionId: string,
  { paidAt, periodStart, periodEnd }: Record<"paidAt" | "periodStart" | "periodEnd", Date>,
  overrides: PurchaseOverrides = {},
): Promise<InvoicedPurchase & { transaction: Transaction }> => {
  const { purchase, invoice } = await createInvoicedRenewal(stand, {
    stage: PurchaseStage.PAID,
    ageMs: stand.clock.now().getTime() - paidAt.getTime(),
    purchase: { deliveredAt: paidAt, ...overrides },
  });

  payInvoice(invoice, paidAt);

  return {
    purchase,
    invoice,
    transaction: await createTestTransaction(purchase.userId, {
      subscriptionId,
      kind: TransactionKind.RENEWAL,
      amountCents: purchase.amountCents,
      providerTxId: invoice.providerRef,
      idempotencyKey: `monobank:${invoice.providerRef}:payment`,
      paidAt,
      periodStart,
      periodEnd,
    }),
  };
};
