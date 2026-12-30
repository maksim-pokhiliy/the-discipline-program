import type {
  ChargeOutcome,
  ChargeStoredCardInput,
  CreatePurchaseInput,
  PurchaseState,
  StatementEntry,
} from "../infrastructure/payment/port";

export type StatementPeriod = { from: Date; to: Date };

export const chargedInputOf = ({
  cardToken: _cardToken,
  customerReturnUrl,
  ...input
}: ChargeStoredCardInput): CreatePurchaseInput => ({
  ...input,
  redirectUrl: customerReturnUrl ?? "",
  storeCard: null,
});

export const chargeOutcomeOf = (
  { providerRef, status, amountCents, currency, modifiedAt }: PurchaseState,
  challengeUrl: string | null = null,
): ChargeOutcome => ({ providerRef, status, amountCents, currency, modifiedAt, challengeUrl });

export const statementOf = (
  states: PurchaseState[],
  { from, to }: StatementPeriod,
): StatementEntry[] =>
  states
    .filter(({ createdAt }) => createdAt >= from && createdAt <= to)
    .map(({ providerRef, reference }) => ({ providerRef, reference }));
