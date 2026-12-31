import { type Prisma, type PurchaseOrder } from "@prisma/client";

import { InternalServerError, TooManyRequestsError } from "@repo/errors";
import { logger } from "@repo/shared";

import { prisma } from "../../db/client";
import { TX_BUDGET_DEFAULT } from "../../db/transaction-config";
import { type TxClient } from "../../db/tx";
import { withMappedErrors } from "../../utils";

import { PAGE_LIFE_MS } from "./purchase-claim";
import { NO_END } from "./purchase-mismatch";

const MS_PER_SECOND = 1_000;
const CROWD_WINDOW_MS = 60 * MS_PER_SECOND;
const MAX_STARTS_PER_WINDOW = 60;

export type NewOrder = Omit<Prisma.PurchaseOrderUncheckedCreateInput, "id" | "createdAt">;

export const pageEndOf = ({ createdAt }: Pick<PurchaseOrder, "createdAt">): Date =>
  new Date(createdAt.getTime() + PAGE_LIFE_MS);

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

export const readOrderRecord = (id: string): Promise<PurchaseOrder | null> =>
  withMappedErrors(prisma.purchaseOrder.findUnique({ where: { id } }), "Purchase order");

const moveOrder = async (
  where: Prisma.PurchaseOrderWhereInput,
  data: Prisma.PurchaseOrderUncheckedUpdateManyInput,
): Promise<boolean> => {
  const { count } = await withMappedErrors(
    prisma.purchaseOrder.updateMany({ where, data }),
    "Purchase order",
  );

  return count === 1;
};

export const publishPage = async (id: string, providerRef: string): Promise<void> => {
  if (!(await moveOrder({ id, stage: "CLAIMED" }, { stage: "OPEN", providerRef }))) {
    throw new InternalServerError("The order was settled before its page was given", {
      orderId: id,
    });
  }
};

export const closeOrder = async (id: string, providerRef: string): Promise<boolean> => {
  const isClosed = await moveOrder(
    { id, providerRef, OR: [{ stage: "OPEN" }, { stage: "UNCONFIRMED", failureCode: NO_END }] },
    { stage: "CLOSED" },
  );

  if (isClosed) {
    logger.info("billing.order.closed", { orderId: id });
  }

  return isClosed;
};

export const noteDecline = async (id: string, failureCode: string | null): Promise<void> => {
  await moveOrder(
    {
      OR: [
        { id, stage: "OPEN" },
        { purchaseId: id, stage: "SIGN_IN" },
      ],
    },
    { failureCode },
  );
};

export const isPageOfOrder = async (purchaseId: string): Promise<boolean> =>
  (await withMappedErrors(
    prisma.purchaseOrder.findFirst({
      where: { purchaseId, stage: "SIGN_IN" },
      select: { id: true },
    }),
    "Purchase order",
  )) !== null;

export const leaveWithoutEnd = (id: string): Promise<boolean> =>
  moveOrder({ id, stage: "OPEN" }, { stage: "UNCONFIRMED", failureCode: NO_END });

export const markRefunded = (id: string, providerRef: string): Promise<boolean> =>
  moveOrder(
    { id, stage: { notIn: ["PAID", "REFUNDED"] } },
    { stage: "REFUNDED", providerRef, failureCode: null },
  );

export const takeOrder = async (
  id: string,
  where: Prisma.PurchaseOrderWhereInput,
  now: Date,
): Promise<PurchaseOrder | null> =>
  (await moveOrder({ AND: [{ id }, where] }, { checkedAt: now })) ? readOrderRecord(id) : null;

export const takeQuestion = (id: string, now: Date, pauseMs: number): Promise<boolean> =>
  moveOrder(
    {
      id,
      OR: [{ checkedAt: null }, { checkedAt: { lte: new Date(now.getTime() - pauseMs) } }],
    },
    { checkedAt: now },
  );
