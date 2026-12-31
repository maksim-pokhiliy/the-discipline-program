import { type Prisma, type Purchase, type Transaction, type TransactionKind } from "@prisma/client";

import { type AlreadyPaidPlan, type StartPurchaseRequest } from "@repo/contracts/billing/purchase";
import { PaymentProcessingError, PurchaseInProgressError } from "@repo/errors";

import { prisma } from "../../db/client";
import { TX_BUDGET_DEFAULT } from "../../db/transaction-config";
import { type TxClient } from "../../db/tx";
import { handlePrismaError, withMappedErrors } from "../../utils";

import { readGraceTerms } from "./grace-terms";
import { type OpenPurchase, readPurchasesInTheWay, toOpenPurchase } from "./purchase-in-the-way";
import { isFreePrice } from "./purchase-rules";
import { decideSale, type PurchaseTerms, readSaleInputs, TERM_FIELDS } from "./purchase-sale";

const MS_PER_SECOND = 1_000;

export const START_LOCK_WAIT_MS = 4_000;
export const PAYMENT_LOCK_WAIT_MS = 30_000;

export const INVOICE_VALIDITY_SECONDS = 3_600;

const PAGE_LIFE_MS = INVOICE_VALIDITY_SECONDS * MS_PER_SECOND;

export type ClaimedPurchase = Pick<Purchase, "id" | "userId" | "expiresAt" | "startedBy"> &
  PurchaseTerms & { productTitle: string };

export type OrderToLink = { id: string; secretHash: string };

type PagesInTheWay = {
  confirmations: Purchase[];
  same: OpenPurchase | null;
  different: OpenPurchase[];
};

export type ClaimOutcome = { alreadyPaid: AlreadyPaidPlan[] } & (
  | { kind: "claimed"; purchase: ClaimedPurchase }
  | ({ kind: "open-in-the-way" } & PagesInTheWay)
);

export const takeLock = async (
  tx: Pick<Prisma.TransactionClient, "$executeRaw">,
  name: string,
  waitMs: number,
): Promise<void> => {
  await tx.$executeRaw`SELECT set_config('lock_timeout', ${String(waitMs)}, true)`;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${name}))`;
};

export const lockAthletePurchases = (
  tx: Pick<Prisma.TransactionClient, "$executeRaw">,
  userId: string,
  waitMs: number,
): Promise<void> => takeLock(tx, `billing-purchase:${userId}`, waitMs);

export const sortInTheWay = (
  inTheWay: Purchase[],
): { confirmations: Purchase[]; open: Purchase[] } => {
  const confirmations = inTheWay.filter(
    ({ kind, stage }) => stage === "CLAIMED" && kind === "RENEWAL",
  );
  const open = inTheWay.filter(({ stage }) => stage === "OPEN");

  if (confirmations.some(({ pageUrl }) => pageUrl === null)) {
    throw new PaymentProcessingError();
  }

  if (confirmations.length + open.length < inTheWay.length) {
    throw new PurchaseInProgressError();
  }

  return { confirmations, open };
};

const splitInTheWay = (inTheWay: Purchase[], terms: PurchaseTerms): PagesInTheWay => {
  const { confirmations, open } = sortInTheWay(inTheWay);
  const same = open.find((purchase) =>
    TERM_FIELDS.every((field) => purchase[field] === terms[field]),
  );

  return {
    confirmations,
    same: same === undefined ? null : toOpenPurchase(same),
    different: open.filter((purchase) => purchase !== same).map(toOpenPurchase),
  };
};

export const hasUndeliveredPayment = async (
  client: Pick<TxClient, "purchase">,
  userId: string,
  productId: string,
): Promise<boolean> => {
  const undelivered = await client.purchase.findFirst({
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

  const graceTerms = await readGraceTerms(tx, { userId, productId }, decidedAt);

  if (graceTerms === null && isFreePrice(inputs.price)) {
    throw new PurchaseInProgressError();
  }

  const { terms, alreadyPaid } = decideSale({ ...inputs, graceTerms }, autoRenew, decidedAt);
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
  _order?: OrderToLink,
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

export const isReturnedInFull = async (
  client: Pick<TxClient, "transaction">,
  { providerRef, amountCents }: Pick<Purchase, "providerRef" | "amountCents">,
): Promise<boolean> => {
  if (providerRef === null) {
    return false;
  }

  const refund = await client.transaction.findUnique({
    where: {
      provider_providerTxId_kind: {
        provider: "MONOBANK",
        providerTxId: providerRef,
        kind: "REFUND",
      },
    },
    select: { amountCents: true },
  });

  return refund !== null && refund.amountCents >= amountCents;
};

export const findKeptPurchase = async (
  client: Pick<TxClient, "purchase" | "transaction">,
  userId: string,
): Promise<Purchase | null> => {
  const paid = await client.purchase.findMany({
    where: { userId, stage: "PAID", amountCents: { gt: 0 } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });

  for (const purchase of paid) {
    if (!(await isReturnedInFull(client, purchase))) {
      return purchase;
    }
  }

  return null;
};
