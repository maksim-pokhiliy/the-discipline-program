import { AppError, ERROR_CODES, InternalServerError } from "@repo/errors";
import { logger } from "@repo/shared";

import { defaultMonitoring } from "../../infrastructure/monitoring";
import { toFailureCode } from "../../infrastructure/payment";
import { handlePrismaError } from "../../utils";

export const failureCodeOf = (error: unknown): string =>
  error instanceof AppError ? error.code : ERROR_CODES.INTERNAL_SERVER_ERROR;

const ACCESS_REFUSED_STATUSES = [401, 403];

export type BankRejection = { status: number; bankCode: string | null };

export const rejectionOf = (error: unknown): BankRejection | null => {
  if (!(error instanceof InternalServerError) || typeof error.details?.status !== "number") {
    return null;
  }

  const { status, errCode } = error.details;

  return { status, bankCode: toFailureCode(typeof errCode === "string" ? errCode : null) };
};

export const isAccessRefused = (error: unknown): boolean =>
  ACCESS_REFUSED_STATUSES.some((status) => rejectionOf(error)?.status === status);

export const toServerError = (error: unknown): unknown =>
  error instanceof AppError && error.statusCode < 500
    ? new InternalServerError("A billing write was refused", { code: error.code })
    : error;

export const throwServerError = (error: unknown, entity: string): never => {
  try {
    return handlePrismaError(error, { entity });
  } catch (mapped) {
    throw toServerError(mapped);
  }
};

export const reportBillingProblem = (
  event: string,
  ids: Record<string, string>,
  error: unknown,
): void => {
  const code = failureCodeOf(error);

  logger.error(event, { ...ids, code });
  defaultMonitoring.captureException(
    error instanceof AppError ? error : new InternalServerError("A billing task failed"),
    { level: "error", tags: { area: "billing", event }, extra: { ...ids, code } },
  );
};
