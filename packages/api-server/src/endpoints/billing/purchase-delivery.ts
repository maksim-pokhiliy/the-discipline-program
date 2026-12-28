import { notImplemented } from "../../utils";

export type UndeliveredReason =
  | "PLAN_DELETED"
  | "PLAN_NOT_ACTIVE"
  | "PRODUCT_WITHOUT_PLANS"
  | "COACH_PROFILE_MISSING";

export const deliverPurchase = async (_purchaseId: string, _now: Date): Promise<void> =>
  notImplemented("deliverPurchase");
