import { billingEnv } from "@repo/env/billing";
import { PaymentsUnavailableError } from "@repo/errors";

import { createTokenCipher } from "../../utils";

const key = billingEnv.BILLING_ENCRYPTION_KEY;

const cardTokenCipher = key ? createTokenCipher({ key, name: "BILLING_ENCRYPTION_KEY" }) : null;

const getCardTokenCipher = () => {
  if (cardTokenCipher === null) {
    throw new PaymentsUnavailableError();
  }

  return cardTokenCipher;
};

export const requireCardTokenKey = (): void => {
  getCardTokenCipher();
};

export const encryptCardToken = (cardToken: string, userId: string): string =>
  getCardTokenCipher().encrypt(cardToken, userId);

export const decryptCardToken = (payload: string, userId: string): string =>
  getCardTokenCipher().decrypt(payload, userId);
