import { type SubscriptionNotice } from "./subscription-notice";

type NoticeFacts = { productTitle: string };

export type PaidNoticeFacts = NoticeFacts & {
  amountCents: number;
  currency: string;
  accessEndsAt: Date;
  nextChargeAt: Date | null;
  isCanceled: boolean;
};

export type ChargeFailedNoticeFacts = NoticeFacts & {
  graceEndsAt: Date;
  repeatAt: Date;
  hasCard: boolean;
};

export type LastDayNoticeFacts = NoticeFacts & {
  graceEndsAt: Date;
  hasCard: boolean;
  hasRetryLeft: boolean;
};

export type ClosedNoticeFacts = NoticeFacts & { canBuyAgain: boolean };

export type CanceledNoticeFacts = NoticeFacts & {
  accessEndsAt: Date;
  isAccessOver: boolean;
};

export type EndsSoonNoticeFacts = NoticeFacts & {
  accessEndsAt: Date;
  canBuyAgain: boolean;
};

export type ProgramClosedNoticeFacts = NoticeFacts & {
  accessEndsAt: Date;
  isInGrace: boolean;
  isAccessOver: boolean;
};

export type SubscriptionWording = Omit<SubscriptionNotice, "profileUrl">;

const notImplemented = (name: string): never => {
  throw new Error(`${name} is not implemented`);
};

export const activeWording = (_facts: PaidNoticeFacts): SubscriptionWording =>
  notImplemented("activeWording");

export const renewedWording = (_facts: PaidNoticeFacts): SubscriptionWording =>
  notImplemented("renewedWording");

export const chargeFailedWording = (_facts: ChargeFailedNoticeFacts): SubscriptionWording =>
  notImplemented("chargeFailedWording");

export const lastDayWording = (_facts: LastDayNoticeFacts): SubscriptionWording =>
  notImplemented("lastDayWording");

export const closedWording = (_facts: ClosedNoticeFacts): SubscriptionWording =>
  notImplemented("closedWording");

export const canceledWording = (_facts: CanceledNoticeFacts): SubscriptionWording =>
  notImplemented("canceledWording");

export const endsSoonWording = (_facts: EndsSoonNoticeFacts): SubscriptionWording =>
  notImplemented("endsSoonWording");

export const programClosedWording = (_facts: ProgramClosedNoticeFacts): SubscriptionWording =>
  notImplemented("programClosedWording");
