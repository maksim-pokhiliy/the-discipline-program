import { type ClaimedPurchase } from "./purchase-claim";

export type NotCharged = "NOT_DUE" | "CLOSED_FOR_GOOD" | "ATHLETE_DELETED" | "IN_THE_WAY" | "HELD";

export type RenewalClaim =
  | { kind: "claimed"; purchase: ClaimedPurchase; encryptedCard: string }
  | { kind: "card-missing"; lastPurchase: { purchaseId: string; providerRef: string } | null }
  | { kind: "not-charged"; reason: NotCharged };

export const claimRenewal = async (_input: {
  userId: string;
  productId: string;
  now: Date;
}): Promise<RenewalClaim> => {
  throw new Error("claimRenewal is not implemented");
};
