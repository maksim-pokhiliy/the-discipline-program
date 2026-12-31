import { type Prisma, type Purchase, type PurchaseOrder } from "@prisma/client";

import { type OrderStatusResponse } from "@repo/contracts/billing/purchase";
import { NotFoundError } from "@repo/errors";
import { logger } from "@repo/shared";

import { prisma } from "../../db/client";
import type { PaymentPort } from "../../infrastructure/payment";
import { CURRENCY_MAP } from "../../mappers/common";
import { withMappedErrors } from "../../utils";
import { readAddressOwner } from "../iam/account-by-email";
import { hashPlainToken } from "../iam/plain-token";

import { reportFailedQuestion } from "./order-questions";
import { takeQuestion } from "./order-record";
import { accessNowOf } from "./paid-period";
import { hasNoPassword } from "./password-link";
import { settlementFailureCodeOf } from "./payment-confirmation";
import { settlePayment } from "./payment-settlement";
import { findPaymentOf } from "./purchase-claim";
import { deliverPurchase } from "./purchase-delivery";
import { isReturnedInFull } from "./purchase-kept";
import { MISMATCH, NO_END } from "./purchase-mismatch";
import { findWork } from "./purchase-work";
import { toSubscriptionState } from "./subscription-now";
import { readUnfinishedMessagesAbout } from "./webhook-ledger";

const QUESTION_PAUSE_MS = 10_000;

const answeredOrderInclude = {
  product: { select: { id: true, slug: true, title: true } },
  purchase: { include: { user: { select: { email: true, deletedAt: true } } } },
} satisfies Prisma.PurchaseOrderInclude;

export type AnsweredOrder = Prisma.PurchaseOrderGetPayload<{
  include: typeof answeredOrderInclude;
}>;

type AnsweredPurchase = NonNullable<AnsweredOrder["purchase"]>;

type OrderFate =
  | { kind: "CHECKING" }
  | { kind: "NOT_PAID" }
  | { kind: "KEPT"; purchase: AnsweredPurchase };

type Received = Extract<OrderStatusResponse, { state: "RECEIVED" }>;
type NotPaid = Extract<OrderStatusResponse, { state: "NOT_PAID" }>;

export type OrderAnswerDeps = { getPayment: () => PaymentPort; now: () => Date };

const findOrderBySecret = (secret: string): Promise<AnsweredOrder | null> =>
  withMappedErrors(
    prisma.purchaseOrder.findUnique({
      where: { secretHash: hashPlainToken(secret) },
      include: answeredOrderInclude,
    }),
    "Purchase order",
  );

export const readOrderBySecret = async (secret: string): Promise<AnsweredOrder> => {
  const order = await findOrderBySecret(secret);

  if (order === null || (order.purchase !== null && order.purchase.user.deletedAt !== null)) {
    throw new NotFoundError("Order not found");
  }

  return order;
};

export const isOfHolder = ({ stage }: Pick<AnsweredOrder, "stage">): boolean => stage === "SIGN_IN";

const fateOfPage = ({
  stage,
  failureCode,
}: Pick<PurchaseOrder, "stage" | "failureCode">): OrderFate => {
  const isOver = stage === "CLOSED" || stage === "REFUNDED";

  return { kind: isOver || (stage === "OPEN" && failureCode !== null) ? "NOT_PAID" : "CHECKING" };
};

export const readFate = async (order: AnsweredOrder): Promise<OrderFate> => {
  const { purchase } = order;

  if (purchase === null) {
    return fateOfPage(order);
  }

  if (purchase.stage !== "PAID") {
    return fateOfPage({ stage: purchase.stage, failureCode: order.failureCode });
  }

  return (await withMappedErrors(isReturnedInFull(prisma, purchase), "Payment"))
    ? { kind: "NOT_PAID" }
    : { kind: "KEPT", purchase };
};

const programOf = ({ product: { id, slug, title } }: AnsweredOrder): Received["program"] => ({
  productId: id,
  slug,
  title,
});

const readBoughtAccess = async (
  { autoRenew }: AnsweredOrder,
  purchase: Purchase,
  now: Date,
): Promise<Received["access"]> => {
  const payment = await findPaymentOf(prisma, purchase);

  if (payment === null || payment.periodStart === null || payment.periodEnd === null) {
    return null;
  }

  const { periodStart, periodEnd: endsAt, paidAt } = payment;
  const isAddedToPeriod = periodStart.getTime() !== paidAt?.getTime();

  return isAddedToPeriod
    ? null
    : { endsAt, nextChargeAt: autoRenew && endsAt > now ? endsAt : null };
};

const readHeldAccess = async (
  { userId, productId }: Purchase,
  now: Date,
): Promise<Received["access"]> => {
  const subscription = await prisma.subscription.findUnique({
    where: { userId_productId: { userId, productId } },
  });

  if (subscription === null) {
    return null;
  }

  const { endsAt, nextChargeAt } = accessNowOf(toSubscriptionState(subscription), now);

  return { endsAt, nextChargeAt };
};

const toReceived = async (
  order: AnsweredOrder,
  purchase: AnsweredPurchase,
  now: Date,
): Promise<Received> => ({
  state: "RECEIVED",
  locale: order.locale,
  program: programOf(order),
  amountCents: purchase.amountCents,
  currency: CURRENCY_MAP[purchase.currency],
  access: isOfHolder(order)
    ? await readHeldAccess(purchase, now)
    : await readBoughtAccess(order, purchase, now),
  account: (await hasNoPassword(prisma, purchase.userId))
    ? { hasPassword: false, email: purchase.user.email === order.email ? order.email : null }
    : { hasPassword: true },
});

const toNotPaid = async (order: AnsweredOrder): Promise<NotPaid> => {
  const { locale, priceId, autoRenew, name, email } = order;
  const isBuyerHidden =
    isOfHolder(order) || (await readAddressOwner(prisma, email)).kind === "WITH_PASSWORD";

  return {
    state: "NOT_PAID",
    locale,
    retry: {
      program: programOf(order),
      priceId,
      autoRenew,
      name: isBuyerHidden ? null : name,
      email: isBuyerHidden ? null : email,
    },
  };
};

export const readOrderStatus = async (secret: string, now: Date): Promise<OrderStatusResponse> => {
  const order = await readOrderBySecret(secret);
  const fate = await readFate(order);

  switch (fate.kind) {
    case "CHECKING":
      return { state: "CHECKING", locale: order.locale };
    case "NOT_PAID":
      return withMappedErrors(toNotPaid(order), "Purchase order");
    case "KEPT":
      return withMappedErrors(toReceived(order, fate.purchase, now), "Purchase order");
  }
};

const isQuestionOpen = (order: AnsweredOrder): boolean => {
  const { purchase } = order;

  if (purchase === null) {
    const { stage, failureCode } = order;

    return stage === "OPEN" || (stage === "UNCONFIRMED" && failureCode === NO_END);
  }

  const { stage, providerRef, failureCode, deliveredAt } = purchase;

  return stage === "PAID"
    ? deliveredAt === null
    : providerRef !== null &&
        (stage === "OPEN" || (stage === "UNCONFIRMED" && failureCode !== MISMATCH));
};

const settleOpenQuestion = async (
  { getPayment, now }: OrderAnswerDeps,
  { id, providerRef, purchase }: AnsweredOrder,
): Promise<void> => {
  const work =
    purchase === null
      ? null
      : await findWork(purchase, await readUnfinishedMessagesAbout(purchase.id));

  if (work?.kind === "deliver") {
    await deliverPurchase(work.purchase.id, now());

    return;
  }

  const paidRef = work?.target.providerRef ?? providerRef;

  if (paidRef !== null) {
    await settlePayment(
      { payment: getPayment(), now },
      {
        purchaseId: purchase?.id ?? id,
        providerRef: paidRef,
        toldStatus: null,
        toldReturnedCents: 0,
        isPageLeftOnMismatch: true,
      },
    );
  }
};

const warnNotAsked = (ids: { orderId?: string }, error: unknown): void => {
  logger.warn("billing.order.question_failed", { ...ids, code: settlementFailureCodeOf(error) });
};

const askAboutOrder = async (deps: OrderAnswerDeps, order: AnsweredOrder): Promise<void> => {
  try {
    if (isQuestionOpen(order) && (await takeQuestion(order.id, deps.now(), QUESTION_PAUSE_MS))) {
      await settleOpenQuestion(deps, order);
    }
  } catch (error) {
    if (order.purchase === null) {
      reportFailedQuestion({ order, error }, deps.now());
    } else {
      warnNotAsked({ orderId: order.id }, error);
    }
  }
};

export const askBankAbout = async (deps: OrderAnswerDeps, secret: string): Promise<void> => {
  try {
    const order = await findOrderBySecret(secret);

    if (order !== null) {
      await askAboutOrder(deps, order);
    }
  } catch (error) {
    warnNotAsked({}, error);
  }
};
