import { type Prisma } from "@prisma/client";

import { logger } from "@repo/shared";

import { type ExtendedPrismaClient, prisma as defaultPrisma } from "../../db/client";
import { TX_BUDGET_BULK } from "../../db/transaction-config";

import {
  MS_PER_DAY,
  RETENTION_ACTION_ITEM_TTL_DAYS,
  RETENTION_INVITE_TOKEN_TTL_DAYS,
  RETENTION_MARKETING_SUBMISSION_TTL_DAYS,
  RETENTION_PURCHASE_ORDER_TTL_DAYS,
} from "./constants";

export type RetentionSweepResult = {
  requestIdempotencyDeleted: number;
  inviteTokenDeleted: number;
  actionItemDeleted: number;
  contactSubmissionDeleted: number;
  purchaseOrderDeleted: number;
};

const subtractDays = (now: Date, days: number): Date => new Date(now.getTime() - days * MS_PER_DAY);

const LINK_OF_BUYER = {
  user: { password: null },
  OR: [
    { createdByAdminId: null },
    { user: { purchases: { some: { orders: { some: { isAccountOpened: true } } } } } },
  ],
} satisfies Prisma.UserInviteTokenWhereInput;

const unpaidOrdersWhere = (createdBefore: Date): Prisma.PurchaseOrderWhereInput => ({
  createdAt: { lt: createdBefore },
  webhookEvents: { none: { processedAt: null } },
  OR: [
    { stage: { in: ["CLAIMED", "CLOSED"] } },
    { stage: "SIGN_IN", purchaseId: null },
    { stage: "SIGN_IN", purchase: { stage: "CLOSED", deliveredAt: null } },
    {
      stage: "SIGN_IN",
      purchase: {
        stage: { in: ["CLAIMED", "UNCONFIRMED"] },
        providerRef: null,
        createdAt: { lt: createdBefore },
      },
    },
  ],
});

export const runRetentionSweep = async (
  client: ExtendedPrismaClient = defaultPrisma,
): Promise<RetentionSweepResult> => {
  const now = new Date();
  const inviteTokenCutoff = subtractDays(now, RETENTION_INVITE_TOKEN_TTL_DAYS);
  const actionItemCutoff = subtractDays(now, RETENTION_ACTION_ITEM_TTL_DAYS);
  const submissionCutoff = subtractDays(now, RETENTION_MARKETING_SUBMISSION_TTL_DAYS);

  const result = await client.$transaction(async (tx) => {
    const requestIdempotency = await tx.requestIdempotency.deleteMany({
      where: { expiresAt: { lt: now } },
    });

    const inviteToken = await tx.userInviteToken.deleteMany({
      where: {
        OR: [{ expiresAt: { lt: inviteTokenCutoff } }, { consumedAt: { lt: inviteTokenCutoff } }],
        NOT: LINK_OF_BUYER,
      },
    });

    const actionItem = await tx.coachActionItem.deleteMany({
      where: { resolvedAt: { lt: actionItemCutoff } },
    });

    const contactSubmissionCount = await tx.$executeRaw`
      DELETE FROM marketing_contact_submissions WHERE "deletedAt" < ${submissionCutoff}
    `;

    const purchaseOrder = await tx.purchaseOrder.deleteMany({
      where: unpaidOrdersWhere(subtractDays(now, RETENTION_PURCHASE_ORDER_TTL_DAYS)),
    });

    return {
      requestIdempotencyDeleted: requestIdempotency.count,
      inviteTokenDeleted: inviteToken.count,
      actionItemDeleted: actionItem.count,
      contactSubmissionDeleted: contactSubmissionCount,
      purchaseOrderDeleted: purchaseOrder.count,
    };
  }, TX_BUDGET_BULK);

  logger.info("retention.sweep.completed", { ...result });

  return result;
};
