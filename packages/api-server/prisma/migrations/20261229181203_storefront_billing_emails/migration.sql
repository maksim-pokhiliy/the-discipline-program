SET LOCAL lock_timeout = '5s';

-- CreateEnum
CREATE TYPE "ChargeStarter" AS ENUM ('RUN', 'ATHLETE');

-- CreateEnum
CREATE TYPE "BillingEmailKind" AS ENUM ('ACTIVE', 'RENEWED', 'CHARGE_FAILED', 'LAST_DAY', 'CLOSED', 'CANCELED', 'ENDS_SOON', 'PROGRAM_CLOSED');

-- CreateEnum
CREATE TYPE "BillingEmailOutcome" AS ENUM ('SENT', 'LAPSED', 'GIVEN_UP');

-- AlterTable
ALTER TABLE "app_purchases" ADD COLUMN     "startedBy" "ChargeStarter";

-- CreateTable
CREATE TABLE "app_billing_emails" (
    "id" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "kind" "BillingEmailKind" NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "facts" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "lapsesAt" TIMESTAMP(3) NOT NULL,
    "firstTriedAt" TIMESTAMP(3),
    "triedAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "settledAt" TIMESTAMP(3),
    "outcome" "BillingEmailOutcome",
    "failureCode" TEXT,

    CONSTRAINT "app_billing_emails_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "app_billing_emails_eventKey_key" ON "app_billing_emails"("eventKey");

-- CreateIndex
CREATE INDEX "app_billing_emails_settledAt_triedAt_idx" ON "app_billing_emails"("settledAt", "triedAt");

-- CreateIndex
CREATE INDEX "app_billing_emails_subscriptionId_idx" ON "app_billing_emails"("subscriptionId");

-- AddForeignKey
ALTER TABLE "app_billing_emails" ADD CONSTRAINT "app_billing_emails_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "app_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
