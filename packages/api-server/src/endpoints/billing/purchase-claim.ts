import { type Prisma, type Purchase, type Transaction, type TransactionKind } from "@prisma/client";

import { type AlreadyPaidPlan, type StartPurchaseRequest } from "@repo/contracts/billing/purchase";
import {
  AlreadyCoveredError,
  AlreadySubscribedError,
  NotForSaleError,
  PaymentProcessingError,
  PurchaseInProgressError,
} from "@repo/errors";

import { prisma } from "../../db/client";
import { TX_BUDGET_DEFAULT } from "../../db/transaction-config";
import { type TxClient } from "../../db/tx";
import { findOrThrow, handlePrismaError, withMappedErrors } from "../../utils";

import { type OpenPurchase, readPurchasesInTheWay, toOpenPurchase } from "./purchase-in-the-way";
import {
  isFreePrice,
  priceForSaleSelect,
  productForSaleSelect,
  saleDecisionOf,
} from "./purchase-rules";
import { subscriptionStateSelect, toSubscriptionState } from "./subscription-now";

const MS_PER_SECOND = 1_000;

export const START_LOCK_WAIT_MS = 4_000;
export const PAYMENT_LOCK_WAIT_MS = 30_000;

export const INVOICE_VALIDITY_SECONDS = 3_600;

const PAGE_LIFE_MS = INVOICE_VALIDITY_SECONDS * MS_PER_SECOND;

const TERM_FIELDS = [
  "productId",
  "priceId",
  "kind",
  "autoRenew",
  "amountCents",
  "currency",
  "periodCount",
  "periodUnit",
] as const;

type PurchaseTerms = Pick<Purchase, (typeof TERM_FIELDS)[number]>;

export type ClaimedPurchase = Pick<Purchase, "id" | "userId" | "expiresAt"> &
  PurchaseTerms & { productTitle: string };

type PagesInTheWay = {
  confirmations: Purchase[];
  same: OpenPurchase | null;
  different: OpenPurchase[];
};

export type ClaimOutcome = { alreadyPaid: AlreadyPaidPlan[] } & (
  | { kind: "claimed"; purchase: ClaimedPurchase }
  | ({ kind: "open-in-the-way" } & PagesInTheWay)
);

const priceToBuySelect = {
  ...priceForSaleSelect,
  productId: true,
  product: { select: productForSaleSelect },
} satisfies Prisma.PriceSelect;

type PriceToBuy = Prisma.PriceGetPayload<{ select: typeof priceToBuySelect }>;

const buyerSubscriptionSelect = {
  ...subscriptionStateSelect,
  id: true,
  productId: true,
  provider: true,
  product: { select: { title: true, plans: { select: { planId: true } } } },
} satisfies Prisma.SubscriptionSelect;

type BuyerSubscription = Prisma.SubscriptionGetPayload<{ select: typeof buyerSubscriptionSelect }>;

type SaleInputs = { price: PriceToBuy; subscriptions: BuyerSubscription[] };

type Sale = { terms: PurchaseTerms; alreadyPaid: AlreadyPaidPlan[] };

export const lockAthletePurchases = async (
  tx: Pick<Prisma.TransactionClient, "$executeRaw">,
  userId: string,
  waitMs: number,
): Promise<void> => {
  await tx.$executeRaw`SELECT set_config('lock_timeout', ${String(waitMs)}, true)`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing-purchase:${userId}`}))`;
};

export const readSaleInputs = async (
  tx: TxClient,
  userId: string,
  priceId: string,
): Promise<SaleInputs> => ({
  price: await findOrThrow(
    tx.price.findUnique({ where: { id: priceId }, select: priceToBuySelect }),
    "Price",
  ),
  subscriptions: await tx.subscription.findMany({
    where: { userId },
    select: buyerSubscriptionSelect,
  }),
});

export const decideSale = (
  { price, subscriptions }: SaleInputs,
  autoRenew: boolean,
  now: Date,
): Sale => {
  const { id: priceId, productId, amountCents, currency, periodCount, periodUnit } = price;
  const own = subscriptions.find((subscription) => subscription.productId === productId);
  const ownState = own === undefined ? null : toSubscriptionState(own);
  const decision = saleDecisionOf({ price, productId, autoRenew, ownState, subscriptions }, now);

  switch (decision.kind) {
    case "already-subscribed":
      throw new AlreadySubscribedError(undefined, { subscriptionId: own?.id });
    case "not-for-sale":
      throw new NotForSaleError(undefined, { reason: decision.reason });
    case "already-covered":
      throw new AlreadyCoveredError(undefined, { coveredBy: decision.coveredBy });
    case "for-sale": {
      const { purchaseKind: kind, alreadyPaid } = decision;
      const terms = { amountCents, currency, periodCount, periodUnit };

      return { terms: { productId, priceId, kind, autoRenew, ...terms }, alreadyPaid };
    }
  }
};

const splitInTheWay = (inTheWay: Purchase[], terms: PurchaseTerms): PagesInTheWay => {
  const charges = inTheWay.filter(({ kind, stage }) => stage === "CLAIMED" && kind === "RENEWAL");
  const open = inTheWay.filter(({ stage }) => stage === "OPEN");

  if (charges.some(({ pageUrl }) => pageUrl === null)) {
    throw new PaymentProcessingError();
  }

  if (charges.length + open.length < inTheWay.length) {
    throw new PurchaseInProgressError();
  }

  const same = open.find((purchase) =>
    TERM_FIELDS.every((field) => purchase[field] === terms[field]),
  );

  return {
    confirmations: charges,
    same: same === undefined ? null : toOpenPurchase(same),
    different: open.filter((purchase) => purchase !== same).map(toOpenPurchase),
  };
};

const hasUndeliveredPayment = async (
  tx: TxClient,
  userId: string,
  productId: string,
): Promise<boolean> => {
  const undelivered = await tx.purchase.findFirst({
    where: { userId, productId, stage: "PAID", deliveredAt: null },
    select: { id: true },
  });

  return undelivered !== null;
};

export const insertClaim = (
  tx: TxClient,
  userId: string,
  terms: PurchaseTerms & Partial<Pick<Purchase, "startedBy">>,
  now: Date,
  lifeMs: number,
): Promise<Purchase> =>
  tx.purchase.create({
    data: {
      ...terms,
      userId,
      stage: "CLAIMED",
      createdAt: now,
      expiresAt: new Date(now.getTime() + lifeMs),
    },
  });

const claimInTx = async (
  tx: TxClient,
  userId: string,
  { priceId, autoRenew }: StartPurchaseRequest,
  now: () => Date,
): Promise<ClaimOutcome> => {
  await lockAthletePurchases(tx, userId, START_LOCK_WAIT_MS);

  const decidedAt = now();
  const inputs = await readSaleInputs(tx, userId, priceId);
  const { productId, product } = inputs.price;

  if (await hasUndeliveredPayment(tx, userId, productId)) {
    throw new PaymentProcessingError();
  }

  if (isFreePrice(inputs.price)) {
    throw new PurchaseInProgressError();
  }

  const { terms, alreadyPaid } = decideSale(inputs, autoRenew, decidedAt);
  const inTheWay = await readPurchasesInTheWay(tx, userId, productId, product.plans, decidedAt);

  if (inTheWay.length > 0) {
    return { kind: "open-in-the-way", alreadyPaid, ...splitInTheWay(inTheWay, terms) };
  }

  const purchase = await insertClaim(tx, userId, terms, decidedAt, PAGE_LIFE_MS);

  return {
    kind: "claimed",
    alreadyPaid,
    purchase: { ...purchase, productTitle: product.title },
  };
};

export const claimPurchase = async (
  userId: string,
  request: StartPurchaseRequest,
  now: () => Date,
): Promise<ClaimOutcome> => {
  try {
    return await prisma.$transaction(
      (tx) => claimInTx(tx, userId, request, now),
      TX_BUDGET_DEFAULT,
    );
  } catch (error) {
    return handlePrismaError(error, { entity: "Purchase" });
  }
};

export type StageMove =
  | { from: "CLAIMED"; to: { stage: "OPEN"; providerRef: string; pageUrl: string } }
  | { from: "CLAIMED"; to: { stage: "UNCONFIRMED" } }
  | {
      from: "CLAIMED";
      providerRef?: string | null;
      to: { stage: "CLOSED" | "UNCONFIRMED"; failureCode: string };
    }
  | {
      from: "UNCONFIRMED";
      providerRef?: string | null;
      to: { stage: "CLOSED"; failureCode: string };
    }
  | { from: "OPEN"; providerRef: string; to: { stage: "CLOSED" } }
  | { from: "OPEN"; providerRef: string; to: { stage: "UNCONFIRMED"; failureCode: string } };

export const movePurchaseIn = async (
  client: Pick<TxClient, "purchase">,
  id: string,
  { from, to, ...held }: StageMove,
): Promise<boolean> => {
  const { count } = await client.purchase.updateMany({
    where: { id, stage: from, ...held },
    data: to,
  });

  return count === 1;
};

export const movePurchase = (id: string, move: StageMove): Promise<boolean> =>
  withMappedErrors(movePurchaseIn(prisma, id, move), "Purchase");

export const closeOpenPurchase = async (id: string, providerRef: string): Promise<void> => {
  await movePurchase(id, { from: "OPEN", providerRef, to: { stage: "CLOSED" } });
};

type PaymentOwner = Pick<Purchase, "id" | "providerRef" | "kind" | "autoRenew">;

export const paymentKindOf = ({
  kind,
  autoRenew,
}: Pick<Purchase, "kind" | "autoRenew">): TransactionKind => {
  if (kind === "RENEWAL") {
    return "RENEWAL";
  }

  return autoRenew ? "INITIAL" : "ONE_OFF";
};

export const findPaymentOf = (
  client: Pick<TxClient, "transaction">,
  purchase: PaymentOwner,
): Promise<Transaction | null> =>
  client.transaction.findFirst({
    where:
      purchase.providerRef === null
        ? { provider: "FREE", providerTxId: purchase.id, kind: "ONE_OFF" }
        : {
            provider: "MONOBANK",
            providerTxId: purchase.providerRef,
            kind: paymentKindOf(purchase),
          },
  });
