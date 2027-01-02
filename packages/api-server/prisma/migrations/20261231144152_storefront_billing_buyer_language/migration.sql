SET LOCAL lock_timeout = '5s';

-- AlterEnum
ALTER TYPE "BillingEmailKind" ADD VALUE 'NO_PASSWORD';

-- AlterTable
ALTER TABLE "app_billing_emails" ADD COLUMN     "locale" TEXT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "isNameFromPurchase" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "locale" TEXT;
