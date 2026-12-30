import { type AthleteSubscription, SubscriptionStatus } from "@repo/contracts/billing/subscription";
import { Currency, PeriodUnit } from "@repo/contracts/common";

const PERIOD_START = "2027-02-10T08:00:00.000Z";
const PERIOD_END = "2027-03-10T08:00:00.000Z";
const CANCELED_AT = "2027-02-20T08:00:00.000Z";

export const ATHLETE_SUBSCRIPTION: AthleteSubscription = {
  id: "clz00000000000000000sub1",
  productId: "clz00000000000000000prd1",
  productTitle: "Strength",
  status: SubscriptionStatus.CANCELED,
  autoRenew: true,
  currentPeriodStart: new Date(PERIOD_START),
  currentPeriodEnd: new Date(PERIOD_END),
  graceEndsAt: null,
  canceledAt: new Date(CANCELED_AT),
  endedAt: null,
  currentPrice: {
    id: "clz00000000000000000prc1",
    amountCents: 120_000,
    currency: Currency.UAH,
    periodCount: 4,
    periodUnit: PeriodUnit.WEEK,
    isAutoRenewOffered: true,
  },
  isAccessOpen: true,
  canCancel: false,
  canPay: true,
  canRetryCharge: false,
  retriesLeft: 0,
  closedReason: null,
  enrolledPlanIds: ["clz00000000000000000pln1"],
};

export const ATHLETE_SUBSCRIPTION_AS_JSON = {
  ...ATHLETE_SUBSCRIPTION,
  currentPeriodStart: PERIOD_START,
  currentPeriodEnd: PERIOD_END,
  canceledAt: CANCELED_AT,
};
