import { type BillingEmail, type Prisma } from "@prisma/client";

import { InternalServerError } from "@repo/errors";
import { logger } from "@repo/shared";

import { prisma } from "../../db/client";
import { withMappedErrors } from "../../utils";

import { reportBillingProblem } from "./billing-report";
import { type ClaimedEmail, claimedEmailInclude } from "./owed-email-truth";
import { before } from "./reconciliation-lists";

const RETRY_AFTER_MS = 10 * 60_000;

const OWED_SELECT = {
  id: true,
  kind: true,
  triedAt: true,
  firstTriedAt: true,
  attempts: true,
} satisfies Prisma.BillingEmailSelect;

export type OwedRow = Prisma.BillingEmailGetPayload<{ select: typeof OWED_SELECT }>;

export const readOwed = (now: Date, take: number, isFirstTryOnly: boolean): Promise<OwedRow[]> =>
  withMappedErrors(
    prisma.billingEmail.findMany({
      where: {
        settledAt: null,
        OR: [
          { triedAt: null },
          ...(isFirstTryOnly ? [] : [{ triedAt: { lte: before(now, RETRY_AFTER_MS) } }]),
        ],
      },
      orderBy: [{ triedAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }, { id: "asc" }],
      take,
      select: OWED_SELECT,
    }),
    "Billing email",
  );

const updateOwed = async (
  where: Pick<BillingEmail, "id"> & Partial<Pick<BillingEmail, "triedAt">>,
  data: Prisma.BillingEmailUpdateManyMutationInput,
): Promise<boolean> => {
  const { count } = await withMappedErrors(
    prisma.billingEmail.updateMany({ where: { ...where, settledAt: null }, data }),
    "Billing email",
  );

  return count > 0;
};

export const claimEmail = async (
  { id, triedAt, firstTriedAt }: OwedRow,
  now: Date,
): Promise<ClaimedEmail | null> => {
  const isClaimed = await updateOwed(
    { id, triedAt },
    { triedAt: now, firstTriedAt: firstTriedAt ?? now, attempts: { increment: 1 } },
  );

  return isClaimed
    ? withMappedErrors(
        prisma.billingEmail.findUnique({ where: { id }, include: claimedEmailInclude }),
        "Billing email",
      )
    : null;
};

export const takeClaimBack = async (
  { id, triedAt, firstTriedAt, attempts }: OwedRow,
  { triedAt: claimedAt }: ClaimedEmail,
): Promise<void> => {
  await updateOwed({ id, triedAt: claimedAt }, { triedAt, firstTriedAt, attempts });
};

export const keepOwed = async ({ id }: OwedRow, failureCode: string): Promise<void> => {
  await updateOwed({ id }, { failureCode });
};

export const warnNotSent = ({ id, kind }: OwedRow, failureCode: string): void => {
  logger.warn("billing.email.not_sent", { emailId: id, kind, failureCode });
};

export const settleEmail = async (
  { id, kind }: OwedRow,
  outcome: "SENT" | "LAPSED",
  now: Date,
): Promise<void> => {
  if (await updateOwed({ id }, { settledAt: now, outcome })) {
    logger.info(outcome === "SENT" ? "billing.email.sent" : "billing.email.lapsed", {
      emailId: id,
      kind,
    });
  }
};

export const giveUpEmail = async (
  { id, kind }: OwedRow,
  failureCode: string,
  now: Date,
): Promise<void> => {
  if (await updateOwed({ id }, { settledAt: now, outcome: "GIVEN_UP", failureCode })) {
    reportBillingProblem(
      "billing.email.given_up",
      { emailId: id, kind, failureCode },
      new InternalServerError("A billing email was given up"),
    );
  }
};
