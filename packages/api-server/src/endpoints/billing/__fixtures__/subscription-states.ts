import { SubscriptionStatus } from "@repo/contracts/billing/subscription";

import { FOUR_WEEKS, MS_PER_DAY } from "../../../utils/date-helpers";
import { type SubscriptionState } from "../subscription-state-machine.types";

export const PERIOD_START = new Date("2027-05-03T09:00:00.000Z");
export const CANCELED_AT = new Date("2027-05-10T12:00:00.000Z");
export const IN_PERIOD = new Date("2027-05-20T12:00:00.000Z");
export const PERIOD_END = new Date("2027-05-31T09:00:00.000Z");
export const IN_GRACE = new Date("2027-06-01T08:00:00.000Z");
export const GRACE_ENDS_AT = new Date("2027-06-02T11:00:00.000Z");
export const NEXT_END = new Date("2027-06-28T09:00:00.000Z");
export const LONG_AFTER = new Date("2027-07-10T08:00:00.000Z");

export const shifted = (instant: Date, ms: number): Date => new Date(instant.getTime() + ms);

export const fourWeeksAfter = (instant: Date): Date => shifted(instant, FOUR_WEEKS * MS_PER_DAY);

export const buildState = (overrides: Partial<SubscriptionState> = {}): SubscriptionState => ({
  status: SubscriptionStatus.ACTIVE,
  autoRenew: true,
  currentPeriodStart: PERIOD_START,
  currentPeriodEnd: PERIOD_END,
  graceEndsAt: null,
  canceledAt: null,
  endedAt: null,
  ...overrides,
});

export const RENEWING = buildState();
export const ONE_OFF = buildState({ autoRenew: false });
export const PAST_DUE = buildState({
  status: SubscriptionStatus.PAST_DUE,
  graceEndsAt: GRACE_ENDS_AT,
});
export const PAST_DUE_WITHOUT_GRACE = buildState({ status: SubscriptionStatus.PAST_DUE });
export const EXPIRED = buildState({ status: SubscriptionStatus.EXPIRED, endedAt: PERIOD_END });

export const canceledAt = (instant: Date | null): SubscriptionState =>
  buildState({ status: SubscriptionStatus.CANCELED, canceledAt: instant });

export const expiredAfterCancelAt = (instant: Date): SubscriptionState =>
  buildState({
    status: SubscriptionStatus.EXPIRED,
    canceledAt: instant,
    endedAt: instant > PERIOD_END ? instant : PERIOD_END,
  });

export const CANCELED = canceledAt(CANCELED_AT);
