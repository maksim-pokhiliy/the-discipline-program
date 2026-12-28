import { type SettlementDeps } from "./payment-settlement";
import { type NotCharged } from "./renewal-claim";

export type RenewalOutcome =
  | { kind: "PAID" | "DECLINED" | "NOT_TAKEN" | "UNANSWERED" }
  | { kind: "NOT_CHARGED"; reason: NotCharged | "NO_ANSWER_ABOUT_CARD" };

export const renewSubscription = async (
  _deps: SettlementDeps,
  _subscription: { userId: string; productId: string },
): Promise<RenewalOutcome> => {
  throw new Error("renewSubscription is not implemented");
};
