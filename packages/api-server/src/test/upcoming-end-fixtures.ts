import { type Prisma } from "@prisma/client";

import { type BillingRunReport } from "../endpoints/billing/billing-run";
import { encryptCardToken } from "../endpoints/billing/card-token-cipher";

import { type BillingFixtureIds, createTrackedBuyer } from "./billing-helpers";
import { runOf } from "./billing-run-fixtures";
import { type FakeEmail } from "./fake-email";
import { cleanupRaw } from "./helpers";
import { type AppliedPurchase, CARD_TOKEN, createAppliedPurchase } from "./payment-fixtures";
import { MS_PER_DAY, PURCHASE_NOW, type PurchaseStand } from "./purchase-stand";
import { after, type Subscriber } from "./renewal-fixtures";
import { createProductOnSale } from "./storefront-fixtures";

export const NOTICE_MS = 3 * MS_PER_DAY;

export type ProgramChange = (subscriber: Subscriber) => Promise<unknown>;

const soleEnrollmentOf = ({ enrollments }: Subscriber) => {
  const [enrollment] = enrollments;

  if (enrollment === undefined) {
    throw new Error("the subscriber has no program");
  }

  return enrollment;
};

export const changeProduct =
  (data: Prisma.ProductUpdateInput): ProgramChange =>
  ({ stand }) =>
    cleanupRaw.product.update({ where: { id: stand.onSale.product.id }, data });

export const changeSoldPlan =
  (data: Prisma.TrainingPlanUpdateInput): ProgramChange =>
  ({ stand }) =>
    cleanupRaw.trainingPlan.update({ where: { id: stand.onSale.plans[0]?.id ?? "" }, data });

export const changeGivenPlan =
  (data: Prisma.TrainingPlanUpdateInput): ProgramChange =>
  (subscriber) =>
    cleanupRaw.trainingPlan.update({ where: { id: soleEnrollmentOf(subscriber).planId }, data });

export const changeEnrollment =
  (data: Prisma.PlanEnrollmentUpdateInput): ProgramChange =>
  (subscriber) =>
    cleanupRaw.planEnrollment.update({ where: { id: soleEnrollmentOf(subscriber).id }, data });

export const archiveSoldPlan = ({ onSale }: Pick<PurchaseStand, "onSale">): Promise<unknown> =>
  cleanupRaw.trainingPlan.update({
    where: { id: onSale.plans[0]?.id ?? "" },
    data: { status: "ARCHIVED" },
  });

export const archiveProgram: ProgramChange = ({ stand }) => archiveSoldPlan(stand);

export const bringProgramBack = changeSoldPlan({ status: "ACTIVE" });

export const runAt = (
  stand: PurchaseStand,
  instant: Date,
  mail?: FakeEmail,
): Promise<BillingRunReport> => {
  stand.clock.set(instant);

  return runOf(stand, mail);
};

type BoughtDays = { days: number; startsAt?: Date; endsAt: Date; isRenewing: boolean };

export const createBoughtDays = async (
  ids: BillingFixtureIds,
  base: PurchaseStand,
  { days, endsAt, startsAt = after(endsAt, -days * MS_PER_DAY), isRenewing }: BoughtDays,
): Promise<AppliedPurchase & { stand: PurchaseStand }> => {
  const price = { periodCount: days, periodUnit: "DAY" } as const;
  const stand = {
    ...base,
    buyer: await createTrackedBuyer(ids),
    onSale: await createProductOnSale(ids, { price }),
  };
  const bought = await createAppliedPurchase(stand, {
    period: { paidAt: startsAt, periodStart: startsAt, periodEnd: endsAt },
    subscription: {
      autoRenew: isRenewing,
      cardToken: isRenewing ? encryptCardToken(CARD_TOKEN, stand.buyer.id) : null,
    },
    purchase: { ...price, autoRenew: isRenewing, deliveredAt: startsAt },
  });

  return { ...bought, stand };
};

export const IN_ELEVEN_DAYS = after(PURCHASE_NOW, 11 * MS_PER_DAY);
