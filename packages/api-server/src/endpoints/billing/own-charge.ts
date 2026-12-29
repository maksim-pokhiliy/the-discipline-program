import { type Subscription } from "@prisma/client";

import { type RetryChargeResponse } from "@repo/contracts/billing/subscription";
import {
  type AppError,
  BadGatewayError,
  InternalServerError,
  NotFoundError,
  PaymentProcessingError,
  PaymentsUnavailableError,
  PurchaseInProgressError,
} from "@repo/errors";

import { prisma } from "../../db/client";
import type { PaymentPort } from "../../infrastructure/payment";
import { findOrThrow, withMappedErrors } from "../../utils";

import { isAccessRefused } from "./billing-report";
import { callAndSettle, type SettleChallenge } from "./charge-call";
import { chargeEndOf } from "./charge-verdict";
import { openConfirmation } from "./confirmation-page";
import { claimOwnCharge, type OwnChargeClaim } from "./own-charge-claim";
import { type SettlementDeps } from "./payment-settlement";
import { toOpenPurchase } from "./purchase-in-the-way";
import { settleConfirmations, settlePages } from "./purchase-page-settlement";
import { recoverUnappliedPurchases } from "./purchase-recovery";
import { type FaultCode } from "./renewal-outcome";

const MAX_ROUNDS = 3;
const REQUEST_INVALID: FaultCode = "REQUEST_INVALID";
const CODES_OF_UNAVAILABLE: ReadonlySet<string> = new Set<FaultCode>([
  "HTTP_401",
  "HTTP_403",
  "CARD_UNREADABLE",
]);

export type BillingRetryDeps = {
  getPayment: () => PaymentPort;
  now?: (() => Date) | undefined;
};

export type BillingRetryApi = {
  retry(userId: string, subscriptionId: string): Promise<RetryChargeResponse>;
};

const readOwnProduct = async (
  userId: string,
  id: string,
): Promise<Pick<Subscription, "productId">> => {
  const subscription = await withMappedErrors(
    prisma.subscription.findFirst({ where: { id, userId }, select: { productId: true } }),
    "Subscription",
  );

  if (subscription === null) {
    throw new NotFoundError("Subscription not found", { id });
  }

  return subscription;
};

const errorOfNotTaken = (failureCode: string | null): AppError => {
  if (failureCode !== null && CODES_OF_UNAVAILABLE.has(failureCode)) {
    return new PaymentsUnavailableError();
  }

  return failureCode === REQUEST_INVALID
    ? new InternalServerError("The charge was refused before it left")
    : new BadGatewayError("monobank did not take the charge");
};

const answerAbout = async (id: string): Promise<RetryChargeResponse> => {
  const charge = await findOrThrow(
    withMappedErrors(prisma.purchase.findUnique({ where: { id } }), "Purchase"),
    "Purchase",
  );
  const { pageUrl, expiresAt, failureCode } = charge;

  switch (chargeEndOf(charge)) {
    case "PAID":
      return { outcome: "PAID" };
    case "DECLINED":
      return { outcome: "DECLINED" };
    case "NOT_TAKEN":
      throw errorOfNotTaken(failureCode);
    case "UNANSWERED":
      return pageUrl === null
        ? { outcome: "IN_PROGRESS" }
        : { outcome: "CONFIRM", pageUrl, expiresAt };
  }
};

const openPageOfBank =
  ({ now }: SettlementDeps): SettleChallenge =>
  (purchase, { challengeUrl }) =>
    openConfirmation(purchase, challengeUrl, now());

const charge = async (
  deps: SettlementDeps,
  claim: Extract<OwnChargeClaim, { kind: "claimed" }>,
): Promise<RetryChargeResponse> => {
  await callAndSettle(deps, claim, openPageOfBank(deps));

  return answerAbout(claim.purchase.id);
};

const settleInTheWay = async (
  deps: SettlementDeps,
  { confirmations, open }: Extract<OwnChargeClaim, { kind: "in-the-way" }>,
): Promise<void> => {
  try {
    await settleConfirmations(deps, confirmations);

    const different = open.map(toOpenPurchase);
    const { problems } = await settlePages(deps, { same: null, different });
    const [firstProblem] = problems;

    if (firstProblem !== undefined) {
      throw firstProblem.error;
    }
  } catch (error) {
    throw isAccessRefused(error) ? new PaymentsUnavailableError() : error;
  }
};

const chargeOrConfirm = async (
  deps: SettlementDeps,
  userId: string,
  productId: string,
): Promise<RetryChargeResponse> => {
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const claim = await claimOwnCharge({ userId, productId, now: deps.now });

    switch (claim.kind) {
      case "claimed":
        return charge(deps, claim);
      case "waiting":
        return { outcome: "CONFIRM", ...claim.page };
      case "in-the-way":
        await settleInTheWay(deps, claim);
    }
  }

  throw new PurchaseInProgressError();
};

export const createBillingRetryApi = ({
  getPayment,
  now = () => new Date(),
}: BillingRetryDeps): BillingRetryApi => ({
  retry: async (userId, subscriptionId) => {
    const deps = { payment: getPayment(), now };
    const { productId } = await readOwnProduct(userId, subscriptionId);
    const { isAskedPaymentProcessing } = await recoverUnappliedPurchases(deps, userId, productId);

    if (isAskedPaymentProcessing) {
      throw new PaymentProcessingError();
    }

    return chargeOrConfirm(deps, userId, productId);
  },
});
