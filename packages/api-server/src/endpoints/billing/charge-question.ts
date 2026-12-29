import { type Purchase } from "@prisma/client";

import type { PaymentPort } from "../../infrastructure/payment";

const SEARCH_BEFORE_MS = 10 * 60_000;
const SEARCH_AFTER_MS = 60 * 60_000;

export type StatementAnswer =
  | { kind: "FOUND"; providerRef: string }
  | { kind: "ABSENT"; isCertain: boolean };

export const findChargeInStatement = async (
  payment: Pick<PaymentPort, "listPayments">,
  { id, createdAt }: Pick<Purchase, "id" | "createdAt">,
): Promise<StatementAnswer> => {
  const recordedAt = createdAt.getTime();
  const entries = await payment.listPayments({
    from: new Date(recordedAt - SEARCH_BEFORE_MS),
    to: new Date(recordedAt + SEARCH_AFTER_MS),
  });
  const found = entries.find(({ reference }) => reference === id);

  return found === undefined
    ? { kind: "ABSENT", isCertain: entries.every(({ reference }) => reference !== null) }
    : { kind: "FOUND", providerRef: found.providerRef };
};
