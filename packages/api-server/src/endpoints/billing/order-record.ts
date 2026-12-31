import { type Prisma, type PurchaseOrder } from "@prisma/client";

import { InternalServerError, TooManyRequestsError } from "@repo/errors";

import { prisma } from "../../db/client";
import { TX_BUDGET_DEFAULT } from "../../db/transaction-config";
import { type TxClient } from "../../db/tx";
import { withMappedErrors } from "../../utils";

import { INVOICE_VALIDITY_SECONDS } from "./purchase-claim";

const MS_PER_SECOND = 1_000;
const CROWD_WINDOW_MS = 60 * MS_PER_SECOND;
const MAX_STARTS_PER_WINDOW = 60;

export type NewOrder = Omit<Prisma.PurchaseOrderUncheckedCreateInput, "id" | "createdAt">;

export const pageEndOf = ({ createdAt }: Pick<PurchaseOrder, "createdAt">): Date =>
  new Date(createdAt.getTime() + INVOICE_VALIDITY_SECONDS * MS_PER_SECOND);

const refuseCrowdIn = async (client: Pick<TxClient, "purchaseOrder">, now: Date): Promise<void> => {
  const last = await client.purchaseOrder.findFirst({
    where: { createdAt: { gt: new Date(now.getTime() - CROWD_WINDOW_MS), lte: now } },
    orderBy: { createdAt: "desc" },
    skip: MAX_STARTS_PER_WINDOW - 1,
    select: { createdAt: true },
  });

  if (last !== null) {
    const waitMs = last.createdAt.getTime() + CROWD_WINDOW_MS - now.getTime();

    throw new TooManyRequestsError("Too many purchases are being started", {
      retryAfter: Math.ceil(waitMs / MS_PER_SECOND),
    });
  }
};

export const refuseCrowd = (now: Date): Promise<void> =>
  withMappedErrors(refuseCrowdIn(prisma, now), "Purchase order");

export const insertOrder = (order: NewOrder, now: Date): Promise<PurchaseOrder> =>
  withMappedErrors(
    prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('billing-order-starts'))`;
      await refuseCrowdIn(tx, now);

      return tx.purchaseOrder.create({ data: { ...order, createdAt: now } });
    }, TX_BUDGET_DEFAULT),
    "Purchase order",
  );

export const publishPage = async (id: string, providerRef: string): Promise<void> => {
  const { count } = await withMappedErrors(
    prisma.purchaseOrder.updateMany({
      where: { id, stage: "CLAIMED" },
      data: { stage: "OPEN", providerRef },
    }),
    "Purchase order",
  );

  if (count === 0) {
    throw new InternalServerError("The order was settled before its page was given", {
      orderId: id,
    });
  }
};
