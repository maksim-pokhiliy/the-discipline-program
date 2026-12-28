import { AppError, ERROR_CODES } from "@repo/errors";

import { notImplemented } from "../../utils";

export const failureCodeOf = (error: unknown): string =>
  error instanceof AppError ? error.code : ERROR_CODES.INTERNAL_SERVER_ERROR;

export const reportBillingProblem = (
  _event: string,
  _ids: Record<string, string>,
  _error: unknown,
): void => notImplemented("reportBillingProblem");
