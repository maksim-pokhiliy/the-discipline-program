import { type Prisma } from "@prisma/client";

import { type AthleteSubscription } from "@repo/contracts/billing/subscription";

import { notImplemented } from "../../utils/not-implemented";

export type AthleteSubscriptionRow = Prisma.SubscriptionGetPayload<{
  select: { id: true; productId: true; product: { select: { title: true } } };
}>;

export type AthleteSubscriptionPriceRow = Prisma.PriceGetPayload<{
  select: {
    id: true;
    amountCents: true;
    currency: true;
    periodCount: true;
    periodUnit: true;
    autoRenew: true;
  };
}>;

export type AthleteSubscriptionAnswers = Pick<
  AthleteSubscription,
  "isAccessOpen" | "canCancel" | "canPay"
> & {
  state: Pick<
    AthleteSubscription,
    | "status"
    | "autoRenew"
    | "currentPeriodStart"
    | "currentPeriodEnd"
    | "graceEndsAt"
    | "canceledAt"
    | "endedAt"
  >;
  currentPrice: AthleteSubscriptionPriceRow | null;
};

export const mapToAthleteSubscription = (
  _subscription: AthleteSubscriptionRow,
  _answers: AthleteSubscriptionAnswers,
): AthleteSubscription => notImplemented("mapToAthleteSubscription");
