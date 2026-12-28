import { type Prisma, type Purchase, type Subscription } from "@prisma/client";

import { SubscriptionStatus } from "@repo/contracts/billing/subscription";

import { type TxClient } from "../../db/tx";
import type { PurchaseState } from "../../infrastructure/payment";

import { encryptCardToken } from "./card-token-cipher";
import { readRefund } from "./payment-refund";
import { type SubscriptionState } from "./subscription-state-machine.types";

type PaidTerms = Pick<
  Prisma.SubscriptionUncheckedCreateInput,
  "provider" | "priceId" | "cardToken"
>;

const encryptStoredCard = (
  { storedCard }: PurchaseState,
  { userId, autoRenew }: Purchase,
): string | null =>
  autoRenew && storedCard?.status === "STORED"
    ? encryptCardToken(storedCard.cardToken, userId)
    : null;

const isRenewing = ({ status, autoRenew }: Subscription): boolean =>
  status === "ACTIVE" && autoRenew;

const keepsTerms = ({ kind, autoRenew }: Purchase, before: Subscription): boolean =>
  kind === "RENEWAL" || (isRenewing(before) && before.provider === "MONOBANK" && !autoRenew);

export const paidTermsOf = (
  purchase: Purchase,
  state: PurchaseState,
  before: Subscription | null,
  next: SubscriptionState,
): PaidTerms => {
  const isCanceled = next.status === SubscriptionStatus.CANCELED;

  if (before !== null && keepsTerms(purchase, before)) {
    const { provider, priceId, cardToken } = before;

    return { provider, priceId, cardToken: isCanceled ? null : cardToken };
  }

  const keptCardToken = before !== null && isRenewing(before) ? before.cardToken : null;

  return {
    provider: "MONOBANK",
    priceId: purchase.priceId,
    cardToken: isCanceled ? null : (encryptStoredCard(state, purchase) ?? keptCardToken),
  };
};

export const isBuyerDeleted = async (tx: TxClient, id: string): Promise<boolean> =>
  (await tx.user.findUnique({ where: { id }, select: { id: true } })) === null;

export const fillMissingCard = async (
  tx: TxClient,
  purchase: Purchase,
  state: PurchaseState,
): Promise<void> => {
  const cardToken = encryptStoredCard(state, purchase);

  if (cardToken === null || readRefund(state).kind === "FULL") {
    return;
  }

  const { userId, productId } = purchase;

  if (await isBuyerDeleted(tx, userId)) {
    return;
  }

  const latestPurchase = await tx.transaction.findFirst({
    where: { subscription: { userId, productId }, kind: { notIn: ["REFUND", "RENEWAL"] } },
    orderBy: [{ paidAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    select: { providerTxId: true },
  });

  if (latestPurchase?.providerTxId !== state.providerRef) {
    return;
  }

  await tx.subscription.updateMany({
    where: {
      userId,
      productId,
      status: { in: ["ACTIVE", "PAST_DUE"] },
      autoRenew: true,
      cardToken: null,
    },
    data: { cardToken },
  });
};
