import { AppError, ERROR_CODES, InternalServerError } from "@repo/errors";
import { logger } from "@repo/shared";

import { defaultMonitoring } from "../../infrastructure/monitoring";

export const failureCodeOf = (error: unknown): string =>
  error instanceof AppError ? error.code : ERROR_CODES.INTERNAL_SERVER_ERROR;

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
