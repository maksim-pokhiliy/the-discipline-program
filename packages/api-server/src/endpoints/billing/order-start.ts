import { type Purchase } from "@prisma/client";

import { type StartOrderRequest, type StartOrderResponse } from "@repo/contracts/billing/purchase";
import { localeCodeSchema } from "@repo/contracts/cms/locale";
import { NotForSaleError, TooManyRequestsError, ValidationError } from "@repo/errors";
import { logger } from "@repo/shared";

import { prisma } from "../../db/client";
import { TX_BUDGET_DEFAULT } from "../../db/transaction-config";
import type { PaymentPort } from "../../infrastructure/payment";
import { withMappedErrors } from "../../utils";
import { readAddressOwner } from "../iam/account-by-email";
import { generatePlainToken, hashPlainToken } from "../iam/plain-token";

import { returnUrlOf, signInUrlOf } from "./order-addresses";
import { insertOrder, type NewOrder, pageEndOf, publishPage, refuseCrowd } from "./order-record";
import { oweLetterAgainInTx } from "./password-link";
import { hasUndeliveredPayment, lockAthletePurchases, START_LOCK_WAIT_MS } from "./purchase-claim";
import { readProductsInTheWay } from "./purchase-in-the-way";
import { createInvoice } from "./purchase-invoice";
import { findKeptPurchase } from "./purchase-kept";
import { isFreePrice, saleDecisionOf, saleRefusalOf } from "./purchase-rules";
import { type PriceToBuy, readBuyerSubscriptions, readPriceToBuy } from "./purchase-sale";
import { holdingChargeWhere } from "./renewal-rules";
import { toSubscriptionState } from "./subscription-now";

export type OrderStartDeps = { getPayment: () => PaymentPort; now: () => Date };

type OrderTerms = Omit<NewOrder, "stage" | "secretHash">;

const LOCALE_ISSUE = { path: "locale", message: "Not a language code", code: "custom" };

const checkLocale = (locale: string): void => {
  if (!localeCodeSchema.safeParse(locale).success) {
    throw new ValidationError("Validation failed", { issues: [LOCALE_ISSUE] });
  }
};

const checkSale = (price: PriceToBuy, autoRenew: boolean): void => {
  const refusal = saleRefusalOf(price, autoRenew);
  const reason = refusal ?? (isFreePrice(price) ? "FREE_PRICE" : null);

  if (reason !== null) {
    throw new NotForSaleError(undefined, { reason });
  }
};

const termsOf = (
  { name, email, locale, autoRenew }: StartOrderRequest,
  { id: priceId, productId, amountCents, currency, periodCount, periodUnit }: PriceToBuy,
): OrderTerms => ({
  productId,
  priceId,
  autoRenew,
  amountCents,
  currency,
  periodCount,
  periodUnit,
  name,
  email,
  locale,
});

const openPage = async (
  payment: PaymentPort,
  terms: OrderTerms,
  productTitle: string,
  now: Date,
): Promise<StartOrderResponse> => {
  const secret = generatePlainToken();
  const order = await insertOrder(
    { ...terms, stage: "CLAIMED", secretHash: hashPlainToken(secret) },
    now,
  );
  const { id: orderId, productId } = order;

  logger.info("billing.order.started", { orderId, productId });

  const { providerRef, redirectUrl: pageUrl } = await createInvoice(
    payment,
    { ...order, productTitle },
    { redirectUrl: returnUrlOf(secret), walletId: orderId },
  );

  await publishPage(orderId, providerRef);
  logger.info("billing.order.opened", { orderId, productId });

  return { outcome: "PAGE", pageUrl, expiresAt: pageEndOf(order) };
};

const sendToSignIn = async (terms: OrderTerms, now: Date): Promise<StartOrderResponse> => {
  const { id: orderId, productId } = await insertOrder({ ...terms, stage: "SIGN_IN" }, now);

  logger.info("billing.order.started", { orderId, productId });

  return { outcome: "SIGN_IN", signInUrl: signInUrlOf(orderId, terms.locale) };
};

const hasChargeWithoutOutcome = async (
  userId: string,
  askedProductId: string,
  now: Date,
): Promise<boolean> => {
  const productId = { in: await readProductsInTheWay(askedProductId) };
  const charge = await prisma.purchase.findFirst({
    where: { ...holdingChargeWhere(now), userId, productId },
    select: { id: true },
  });

  return charge !== null;
};

const canBeSoldTo = async (
  userId: string,
  price: PriceToBuy,
  autoRenew: boolean,
  now: Date,
): Promise<boolean> => {
  const { productId } = price;
  const subscriptions = await readBuyerSubscriptions(prisma, userId);
  const own = subscriptions.find((subscription) => subscription.productId === productId);
  const ownState = own === undefined ? null : toSubscriptionState(own);
  const { kind } = saleDecisionOf({ price, productId, autoRenew, ownState, subscriptions }, now);

  return (
    kind === "for-sale" &&
    !(await hasUndeliveredPayment(prisma, userId, productId)) &&
    !(await hasChargeWithoutOutcome(userId, productId, now))
  );
};

const sendLetterAgain = async (
  { id: purchaseId, userId }: Pick<Purchase, "id" | "userId">,
  now: Date,
): Promise<void> => {
  try {
    await prisma.$transaction(async (tx) => {
      await lockAthletePurchases(tx, userId, START_LOCK_WAIT_MS);
      await oweLetterAgainInTx(tx, purchaseId, now, { keepsLastLink: true });
    }, TX_BUDGET_DEFAULT);
  } catch (error) {
    if (!(error instanceof TooManyRequestsError)) {
      throw error;
    }
  }
};

const askForPassword = async (userId: string, now: Date): Promise<StartOrderResponse> => {
  const kept = await findKeptPurchase(prisma, userId);

  if (kept === null) {
    return { outcome: "WRITE_TO_US" };
  }

  await sendLetterAgain(kept, now);

  return { outcome: "SET_PASSWORD" };
};

export const startOrder = async (
  { getPayment, now }: OrderStartDeps,
  request: StartOrderRequest,
): Promise<StartOrderResponse> => {
  checkLocale(request.locale);

  const payment = getPayment();
  const { email, priceId, autoRenew } = request;
  const price = await withMappedErrors(readPriceToBuy(prisma, priceId), "Price");

  checkSale(price, autoRenew);
  await refuseCrowd(now());

  const owner = await withMappedErrors(readAddressOwner(prisma, email), "User");
  const terms = termsOf(request, price);
  const { title } = price.product;

  switch (owner.kind) {
    case "NOBODY":
      return openPage(payment, terms, title, now());
    case "WITH_PASSWORD":
      return sendToSignIn(terms, now());
    case "OUT_OF_REACH":
      return { outcome: "WRITE_TO_US" };
    case "ATHLETE_WITHOUT_PASSWORD": {
      const { userId } = owner;
      const isForSale = await withMappedErrors(
        canBeSoldTo(userId, price, autoRenew, now()),
        "Purchase",
      );

      return isForSale
        ? openPage(payment, terms, title, now())
        : withMappedErrors(askForPassword(userId, now()), "Purchase");
    }
  }
};
