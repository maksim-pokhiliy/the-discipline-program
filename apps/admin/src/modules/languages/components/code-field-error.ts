import { requestFieldErrorOf } from "@app/lib/hooks";

const DUPLICATE_CODE_MESSAGE = "A language with this code already exists";

export const codeFieldErrorOf = (error: unknown): string | null =>
  requestFieldErrorOf(error, "code", DUPLICATE_CODE_MESSAGE);
