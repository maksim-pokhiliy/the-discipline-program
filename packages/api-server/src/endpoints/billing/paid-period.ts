import { type Period } from "@repo/contracts/common";

import { notImplemented } from "../../utils/not-implemented";

import { type SubscriptionState } from "./subscription-state-machine.types";

export type Payment = { paidAt: Date; period: Period } & (
  | { kind: "purchase"; autoRenew: boolean }
  | { kind: "renewal" }
);

export type AppliedPayment = {
  next: SubscriptionState;
  periodStart: Date;
  periodEnd: Date;
};

export const accessEndOf = (_state: SubscriptionState): Date | null =>
  notImplemented("accessEndOf");

export const applyPayment = (_state: SubscriptionState | null, _payment: Payment): AppliedPayment =>
  notImplemented("applyPayment");
