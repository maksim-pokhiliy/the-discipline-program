import { type Prisma } from "@prisma/client";
import { z } from "zod";

import { alreadyPaidPlanSchema } from "@repo/contracts/billing/purchase";
import { letterLanguageOf } from "@repo/email";
import {
  AlreadyCoveredError,
  AlreadySubscribedError,
  ERROR_CODES,
  NotFoundError,
  NotForSaleError,
  PaymentProcessingError,
  PurchaseInProgressError,
} from "@repo/errors";
import { logger } from "@repo/shared";

import { prisma } from "../../db/client";
import type { PaymentPort } from "../../infrastructure/payment";
import { withMappedErrors } from "../../utils";
import { generatePlainToken, hashPlainToken } from "../iam/plain-token";

import { failureCodeOf, reportBillingProblem } from "./billing-report";
import { athleteHomeUrl, refusalUrlOf, returnUrlOf, unknownLinkUrl } from "./order-addresses";
import { accessNowOf } from "./paid-period";
import { createBillingPurchaseApi } from "./purchase";
import { standingOf } from "./purchase-kept";
import { subscriptionStateSelect, toSubscriptionState } from "./subscription-now";

const PAUSE_MS = 1_000;
const LONGEST_WAIT_MS = 35_000;

const orderToOpenInclude = {
  product: { select: { slug: true } },
  purchase: true,
} satisfies Prisma.PurchaseOrderInclude;

type OrderToOpen = Prisma.PurchaseOrderGetPayload<{ include: typeof orderToOpenInclude }>;

export type CheckoutDeps = {
  getPayment: () => PaymentPort;
  now: () => Date;
  wait: (ms: number) => Promise<void>;
};

type Opening = { kind: "LOCATION"; location: string } | { kind: "BUSY"; order: OrderToOpen };

type Settled = { order: OrderToOpen } | { location: string };

const coverDetailsSchema = z.object({ coveredBy: z.array(alreadyPaidPlanSchema) });

const readEarliestEnd = async (
  where: Prisma.SubscriptionWhereInput,
  now: Date,
): Promise<Date | null> => {
  const subscriptions = await withMappedErrors(
    prisma.subscription.findMany({ where, select: subscriptionStateSelect }),
    "Subscription",
  );
  const [earliest] = subscriptions
    .map((subscription) => accessNowOf(toSubscriptionState(subscription), now))
    .flatMap(({ endsAt, nextChargeAt }) => (nextChargeAt === null ? [endsAt] : []))
    .sort((one, other) => one.getTime() - other.getTime());

  return earliest ?? null;
};

const findOrder = async (id: string, userId: string, now: Date): Promise<Settled> => {
  const order = await withMappedErrors(
    prisma.purchaseOrder.findUnique({ where: { id }, include: orderToOpenInclude }),
    "Purchase order",
  );
  const standing = await withMappedErrors(standingOf(prisma, order, userId), "Payment");

  if (order === null || standing === "NOT_HIS") {
    return { location: unknownLinkUrl() };
  }

  if (standing === "PAID") {
    const until = await readEarliestEnd({ userId, productId: order.productId }, now);

    return { location: refusalUrlOf(order, "ALREADY_YOURS", until) };
  }

  return { order };
};

const readCoverEnd = ({ details }: AlreadyCoveredError, now: Date): Promise<Date | null> => {
  const { coveredBy } = coverDetailsSchema.parse(details);

  return readEarliestEnd({ id: { in: coveredBy.map((plan) => plan.subscriptionId) } }, now);
};

const locationOfRefusal = async (
  order: OrderToOpen,
  error: unknown,
  now: Date,
): Promise<string> => {
  if (error instanceof AlreadySubscribedError) {
    return refusalUrlOf(order, "ALREADY_YOURS");
  }

  if (error instanceof AlreadyCoveredError) {
    return refusalUrlOf(order, "ALREADY_YOURS", await readCoverEnd(error, now));
  }

  if (error instanceof PaymentProcessingError) {
    return refusalUrlOf(order, "PAYMENT_PROCESSING");
  }

  if (error instanceof NotForSaleError || error instanceof NotFoundError) {
    return refusalUrlOf(order, "NOT_FOR_SALE");
  }

  return refusalUrlOf(order, "PAYMENTS_DOWN");
};

const tellFailure = (orderId: string, error: unknown): void => {
  const code = failureCodeOf(error);

  if (code === ERROR_CODES.INTERNAL_SERVER_ERROR) {
    reportBillingProblem("billing.order.not_opened", { orderId }, error);
  } else {
    logger.warn("billing.order.not_opened", { orderId, code });
  }
};

const startPurchaseOf = async (
  { getPayment, now }: CheckoutDeps,
  { id, priceId, autoRenew }: OrderToOpen,
  userId: string,
): Promise<string> => {
  const secret = generatePlainToken();
  const { pageUrl } = await createBillingPurchaseApi({ getPayment, now }).start(
    userId,
    { priceId, autoRenew },
    { id, secretHash: hashPlainToken(secret), redirectUrl: returnUrlOf(secret) },
  );

  return pageUrl ?? athleteHomeUrl();
};

const tryToOpen = async (deps: CheckoutDeps, orderId: string, userId: string): Promise<Opening> => {
  const found = await findOrder(orderId, userId, deps.now());

  if ("location" in found) {
    return { kind: "LOCATION", location: found.location };
  }

  const { order } = found;

  try {
    return { kind: "LOCATION", location: await startPurchaseOf(deps, order, userId) };
  } catch (error) {
    if (error instanceof PurchaseInProgressError) {
      return { kind: "BUSY", order };
    }

    tellFailure(orderId, error);

    const after = await findOrder(orderId, userId, deps.now());

    return {
      kind: "LOCATION",
      location:
        "location" in after ? after.location : await locationOfRefusal(order, error, deps.now()),
    };
  }
};

export const readOrderLanguage = async (orderId: string): Promise<string | null> => {
  try {
    const order = await withMappedErrors(
      prisma.purchaseOrder.findUnique({ where: { id: orderId }, select: { locale: true } }),
      "Purchase order",
    );

    return order === null ? null : letterLanguageOf(order.locale);
  } catch (error) {
    logger.warn("billing.order.language_unread", { orderId, code: failureCodeOf(error) });

    return null;
  }
};

export const openOrderForAthlete = async (
  deps: CheckoutDeps,
  orderId: string,
  userId: string,
): Promise<{ location: string }> => {
  const lastTryAt = deps.now().getTime() + LONGEST_WAIT_MS;
  let opening = await tryToOpen(deps, orderId, userId);

  while (opening.kind === "BUSY") {
    if (deps.now().getTime() + PAUSE_MS > lastTryAt) {
      return { location: refusalUrlOf(opening.order, "PAYMENT_PROCESSING") };
    }

    await deps.wait(PAUSE_MS);
    opening = await tryToOpen(deps, orderId, userId);
  }

  return { location: opening.location };
};
