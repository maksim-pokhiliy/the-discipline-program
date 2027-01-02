import { type PrismaClient } from "@prisma/client";

import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";

export const clearAll = async (db: PrismaClient): Promise<void> => {
  await db.billingWebhookEvent.deleteMany();
  await db.purchaseOrder.deleteMany();
  await db.transaction.deleteMany();
  await db.subscription.deleteMany();
  await db.purchase.deleteMany();
  await db.productPlan.deleteMany();
  await db.planEnrollment.deleteMany();
  await db.coachNote.deleteMany();
  await db.coachActionItem.deleteMany();
  await db.trainingPlan.deleteMany();
  await db.coachAthleteAssignment.deleteMany();
  await db.athleteProfile.deleteMany();
  await db.coachProfile.deleteMany();
  await db.marketingContactSubmission.deleteMany();
  await db.marketingPageSection.deleteMany();
  await db.marketingPage.deleteMany();
  await db.productTranslation.deleteMany();
  await db.marketingLocale.deleteMany({ where: { code: { not: DEFAULT_LOCALE_CODE } } });
  await db.price.deleteMany();
  await db.product.deleteMany();
  await db.marketingBlogPost.deleteMany();
  await db.marketingReview.deleteMany();
  await db.userInviteToken.deleteMany();
  await db.user.deleteMany();
  await db.label.deleteMany();
  await db.exercise.deleteMany();
};
