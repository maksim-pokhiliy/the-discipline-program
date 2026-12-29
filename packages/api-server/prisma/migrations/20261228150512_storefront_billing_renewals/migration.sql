SET LOCAL lock_timeout = '5s';

-- AlterEnum
ALTER TYPE "PurchaseKind" ADD VALUE 'RENEWAL';

-- AlterTable
ALTER TABLE "app_purchases" ADD COLUMN     "checkedAt" TIMESTAMP(3),
ADD COLUMN     "failureCode" TEXT;

-- AlterTable
ALTER TABLE "app_subscriptions" ADD COLUMN     "nextChargeAt" TIMESTAMP(3);
