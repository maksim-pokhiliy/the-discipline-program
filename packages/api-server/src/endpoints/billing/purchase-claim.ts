import {
  type Prisma,
  type Purchase,
  type PurchaseStage,
  type Transaction,
  type TransactionKind,
} from "@prisma/client";

import { type AlreadyPaidPlan, type StartPurchaseRequest } from "@repo/contracts/billing/purchase";
import {
  AlreadyCoveredError,
  AlreadySubscribedError,
  InternalServerError,
  NotForSaleError,
  PurchaseInProgressError,
} from "@repo/errors";

import { prisma } from "../../db/client";
import { TX_BUDGET_DEFAULT } from "../../db/transaction-config";
import { type TxClient } from "../../db/tx";
import { findOrThrow, handlePrismaError } from "../../utils";

import { priceForSaleSelect, productForSaleSelect, saleDecisionOf } from "./purchase-rules";
import { subscriptionStateSelect, toSubscriptionState } from "./subscription-now";

const CLAIM_MS = 30_000;
const MS_PER_SECOND = 1_000;

export const INVOICE_VALIDITY_SECONDS = 3_600;

const STAGES_IN_THE_WAY: PurchaseStage[] = ["CLAIMED", "OPEN"];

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

export type OpenPurchase = Pick<Purchase, "id" | "expiresAt"> & {
  providerRef: string;
  pageUrl: string;
};

export type ClaimOutcome = { alreadyPaid: AlreadyPaidPlan[] } & (
  | { kind: "claimed"; purchase: ClaimedPurchase }
  | { kind: "open-in-the-way"; same: OpenPurchase | null; different: OpenPurchase[] }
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
): Promise<void> => {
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

export const readProductsInTheWay = async (
  client: Pick<TxClient, "productPlan">,
  boughtProductId: string,
  boughtPlans: { planId: string }[],
): Promise<string[]> => {
  const bindings = await client.productPlan.findMany({
    where: { planId: { in: boughtPlans.map(({ planId }) => planId) } },
    distinct: ["productId"],
    select: { productId: true },
  });

  return [boughtProductId, ...bindings.map(({ productId }) => productId)];
};

const readPurchasesInTheWay = async (
  tx: TxClient,
  userId: string,
  { productId: boughtProductId, product }: PriceToBuy,
  now: Date,
): Promise<Purchase[]> => {
  const productId = { in: await readProductsInTheWay(tx, boughtProductId, product.plans) };

  await tx.purchase.updateMany({
    where: {
      userId,
      productId,
      stage: "CLAIMED",
      createdAt: { lte: new Date(now.getTime() - CLAIM_MS) },
    },
    data: { stage: "UNCONFIRMED" },
  });

  return tx.purchase.findMany({
    where: { userId, productId, stage: { in: STAGES_IN_THE_WAY } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
};

const toOpenPurchase = ({ id, expiresAt, providerRef, pageUrl }: Purchase): OpenPurchase => {
  if (providerRef === null || pageUrl === null) {
    throw new InternalServerError("An open purchase has no invoice", { id });
  }

  return { id, expiresAt, providerRef, pageUrl };
};

const splitOpenInTheWay = (
  inTheWay: Purchase[],
  terms: PurchaseTerms,
): { same: OpenPurchase | null; different: OpenPurchase[] } => {
  if (inTheWay.some(({ stage }) => stage === "CLAIMED")) {
    throw new PurchaseInProgressError();
  }

  const same = inTheWay.find((purchase) =>
    TERM_FIELDS.every((field) => purchase[field] === terms[field]),
  );

  return {
    same: same === undefined ? null : toOpenPurchase(same),
    different: inTheWay.filter((purchase) => purchase !== same).map(toOpenPurchase),
  };
};

const insertClaim = (
  tx: TxClient,
  userId: string,
  terms: PurchaseTerms,
  now: Date,
): Promise<Purchase> =>
  tx.purchase.create({
    data: {
      ...terms,
      userId,
      stage: "CLAIMED",
      createdAt: now,
      expiresAt: new Date(now.getTime() + INVOICE_VALIDITY_SECONDS * MS_PER_SECOND),
    },
  });

const claimInTx = async (
  tx: TxClient,
  userId: string,
  { priceId, autoRenew }: StartPurchaseRequest,
  now: () => Date,
): Promise<ClaimOutcome> => {
  await lockAthletePurchases(tx, userId);

  const decidedAt = now();
  const inputs = await readSaleInputs(tx, userId, priceId);
  const { price } = inputs;
  const { terms, alreadyPaid } = decideSale(inputs, autoRenew, decidedAt);
  const inTheWay = await readPurchasesInTheWay(tx, userId, price, decidedAt);

  if (inTheWay.length > 0) {
    return { kind: "open-in-the-way", alreadyPaid, ...splitOpenInTheWay(inTheWay, terms) };
  }

  const purchase = await insertClaim(tx, userId, terms, decidedAt);

  return {
    kind: "claimed",
    alreadyPaid,
    purchase: { ...purchase, productTitle: price.product.title },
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

type StageMove =
  | { from: "CLAIMED"; to: { stage: "OPEN"; providerRef: string; pageUrl: string } }
  | { from: "CLAIMED"; to: { stage: "UNCONFIRMED" } }
  | { from: "OPEN"; providerRef: string; to: { stage: "CLOSED" } };

export const movePurchase = async (
  id: string,
  { from, to, ...held }: StageMove,
): Promise<boolean> => {
  try {
    const { count } = await prisma.purchase.updateMany({
      where: { id, stage: from, ...held },
      data: to,
    });

    return count === 1;
  } catch (error) {
    return handlePrismaError(error, { entity: "Purchase" });
  }
};

type PaymentOwner = Pick<Purchase, "id" | "providerRef" | "autoRenew">;

export const paymentKindOf = ({ autoRenew }: Pick<Purchase, "autoRenew">): TransactionKind =>
  autoRenew ? "INITIAL" : "ONE_OFF";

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
