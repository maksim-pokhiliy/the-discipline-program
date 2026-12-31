import { z } from "zod";

export const DEFAULT_LOCALE_CODE = "en";

export const LOCALE_CONSTANTS = {
  CODE_PATTERN: /^[a-z]{2,3}$/,
  MIN_CODE_LENGTH: 2,
  MAX_CODE_LENGTH: 3,
  MAX_NAME_LENGTH: 50,
} as const;

export const RESERVED_LOCALE_CODES: readonly string[] = ["api", "faq"];

const LOCALE_CODE_RULE_MESSAGE = "Use two or three lowercase letters";

export const localeCodeSchema = z
  .string()
  .min(LOCALE_CONSTANTS.MIN_CODE_LENGTH, LOCALE_CODE_RULE_MESSAGE)
  .max(LOCALE_CONSTANTS.MAX_CODE_LENGTH, LOCALE_CODE_RULE_MESSAGE)
  .regex(LOCALE_CONSTANTS.CODE_PATTERN, LOCALE_CODE_RULE_MESSAGE)
  .refine(
    (code) => !RESERVED_LOCALE_CODES.includes(code),
    (code) => ({ message: `The locale code "${code}" is reserved by a path of the site` }),
  );
