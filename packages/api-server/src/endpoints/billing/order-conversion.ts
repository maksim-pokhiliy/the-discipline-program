import { type Purchase, type PurchaseOrder, Role } from "@prisma/client";

import { InternalServerError } from "@repo/errors";
import { logger } from "@repo/shared";

import { type TxClient } from "../../db/tx";
import { findOrThrow } from "../../utils";
import { createPendingAthleteInTx } from "../iam/account-by-email";

import { reportBillingProblem } from "./billing-report";
import { pageEndOf } from "./order-record";
import { lockAthletePurchases, PAYMENT_LOCK_WAIT_MS, takeLock } from "./purchase-claim";
import { purchaseKindOf } from "./purchase-rules";
import { lockSubscription, toSubscriptionState } from "./subscription-now";

export type BecomeInput = {
  orderId: string;
  providerRef: string;
  now: Date;
  readPaidAt: () => Promise<Date>;
};

export type BecomePurchase = Pick<Purchase, "id" | "userId" | "productId"> & {
  isNotAthlete: boolean;
};

export const lockOrder = async (
  tx: TxClient,
  id: string,
  waitMs: number,
): Promise<PurchaseOrder> => {
  const { email } = await findOrThrow(
    tx.purchaseOrder.findUnique({ where: { id }, select: { email: true } }),
    "Purchase",
  );

  await takeLock(tx, `billing-address:${email}`, waitMs);
  await tx.$executeRaw`SELECT 1 FROM app_purchase_orders WHERE id = ${id} FOR UPDATE`;

  return findOrThrow(tx.purchaseOrder.findUnique({ where: { id } }), "Purchase");
};

const checkCanBePaid = ({ id, stage, providerRef }: PurchaseOrder, paidRef: string): void => {
  if (stage === "REFUNDED") {
    throw new InternalServerError("The order was refunded before its payment was recorded", {
      orderId: id,
    });
  }

  if (providerRef !== null && providerRef !== paidRef) {
    throw new InternalServerError("The order holds another invoice", { orderId: id });
  }
};

const isNotAthlete = async (tx: TxClient, userId: string): Promise<boolean> => {
  const user = await tx.user.findUnique({ where: { id: userId }, select: { role: true } });

  return user !== null && user.role !== Role.ATHLETE;
};

const insertPurchase = async (
  tx: TxClient,
  order: PurchaseOrder,
  userId: string,
  { providerRef, now, readPaidAt }: BecomeInput,
): Promise<void> => {
  const { id, productId, priceId, autoRenew } = order;
  const { amountCents, currency, periodCount, periodUnit } = order;
  const before = await lockSubscription(tx, userId, productId);
  const state = before === null ? null : toSubscriptionState(before);

  await tx.purchase.create({
    data: {
      id,
      userId,
      productId,
      priceId,
      kind: purchaseKindOf(state, await readPaidAt()) ?? "EXTENSION",
      autoRenew,
      amountCents,
      currency,
      periodCount,
      periodUnit,
      stage: "OPEN",
      providerRef,
      createdAt: now,
      expiresAt: pageEndOf(order),
    },
  });
};

export const becomePurchaseInTx = async (
  tx: TxClient,
  input: BecomeInput,
): Promise<BecomePurchase | null> => {
  const { orderId: id, providerRef } = input;
  const order = await lockOrder(tx, id, PAYMENT_LOCK_WAIT_MS);

  if (order.stage === "PAID") {
    return null;
  }

  checkCanBePaid(order, providerRef);

  const { name, email, productId } = order;
  const { userId, isCreated } = await createPendingAthleteInTx(tx, { email, name });

  await lockAthletePurchases(tx, userId, PAYMENT_LOCK_WAIT_MS);
  await insertPurchase(tx, order, userId, input);
  await tx.purchaseOrder.update({
    where: { id },
    data: {
      stage: "PAID",
      providerRef,
      purchaseId: id,
      isAccountOpened: isCreated,
      failureCode: null,
    },
  });
  await tx.billingWebhookEvent.updateMany({ where: { orderId: id }, data: { purchaseId: id } });

  return { id, userId, productId, isNotAthlete: await isNotAthlete(tx, userId) };
};

export const reportBecamePurchase = ({
  id: orderId,
  userId,
  productId,
  isNotAthlete: isForStaff,
}: BecomePurchase): void => {
  logger.info("billing.order.became_purchase", { orderId, productId });

  if (isForStaff) {
    reportBillingProblem(
      "billing.order.not_athlete",
      { orderId, userId },
      new InternalServerError("A payment without an account landed on an account of the staff"),
    );
  }
};
