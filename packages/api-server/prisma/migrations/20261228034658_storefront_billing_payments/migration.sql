SET LOCAL lock_timeout = '5s';

-- AlterTable
ALTER TABLE "app_billing_webhook_events" ADD COLUMN     "purchaseId" TEXT;

-- AlterTable
ALTER TABLE "app_purchases" ADD COLUMN     "deliveredAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "app_transactions" ADD COLUMN     "paidAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "lms_plan_enrollments" ADD COLUMN     "copiedFromPlanId" TEXT;

-- CreateIndex
CREATE INDEX "app_billing_webhook_events_purchaseId_idx" ON "app_billing_webhook_events"("purchaseId");

-- CreateIndex
CREATE INDEX "lms_plan_enrollments_copiedFromPlanId_idx" ON "lms_plan_enrollments"("copiedFromPlanId");

-- AddForeignKey
ALTER TABLE "app_billing_webhook_events" ADD CONSTRAINT "app_billing_webhook_events_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "app_purchases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lms_plan_enrollments" ADD CONSTRAINT "lms_plan_enrollments_copiedFromPlanId_fkey" FOREIGN KEY ("copiedFromPlanId") REFERENCES "lms_training_plans"("id") ON DELETE SET NULL ON UPDATE CASCADE;
