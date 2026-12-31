import { ConflictError, ValidationError } from "@repo/errors";
import { getIssues } from "@repo/query";

export const requestFieldErrorOf = (
  error: unknown,
  field: string,
  takenMessage: string,
): string | null => {
  if (error instanceof ConflictError && error.details?.field === field) {
    return takenMessage;
  }

  if (error instanceof ValidationError) {
    return getIssues(error)?.find((issue) => issue.path === field)?.message ?? null;
  }

  return null;
};
