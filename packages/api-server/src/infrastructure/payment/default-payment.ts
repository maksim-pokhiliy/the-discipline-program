import { monobankEnv } from "@repo/env/monobank";
import { PaymentsUnavailableError } from "@repo/errors";

import { createDefaultPayment } from "./create-default-payment";
import type { PaymentPort } from "./port";

let cachedPayment: PaymentPort | null = null;

export const getDefaultPayment = (): PaymentPort => {
  if (cachedPayment) {
    return cachedPayment;
  }

  const { MONOBANK_API_URL, MONOBANK_MERCHANT_TOKEN, MONOBANK_WEBHOOK_PUBLIC_KEY } = monobankEnv;

  if (!MONOBANK_MERCHANT_TOKEN || !MONOBANK_API_URL) {
    throw new PaymentsUnavailableError();
  }

  cachedPayment = createDefaultPayment({
    MONOBANK_API_URL,
    MONOBANK_MERCHANT_TOKEN,
    MONOBANK_WEBHOOK_PUBLIC_KEY,
  });

  return cachedPayment;
};
