import { createEnv } from "@t3-oss/env-nextjs";
import { z } from "zod";

const PRINTABLE_ASCII_WITHOUT_SPACES = /^[\x21-\x7e]+$/;

export const monobankEnv = createEnv({
  server: {
    MONOBANK_API_URL: z.string().url().default("https://api.monobank.ua"),
    MONOBANK_MERCHANT_TOKEN: z.string().trim().regex(PRINTABLE_ASCII_WITHOUT_SPACES).optional(),
    MONOBANK_WEBHOOK_PUBLIC_KEY: z.string().optional(),
  },
  client: {},
  experimental__runtimeEnv: {},
  skipValidation: !!process.env.SKIP_ENV_VALIDATION,
  emptyStringAsUndefined: true,
});
