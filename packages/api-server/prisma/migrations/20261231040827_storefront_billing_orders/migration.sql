SET LOCAL lock_timeout = '5s';

-- CreateEnum
CREATE TYPE "PurchaseOrderStage" AS ENUM ('SIGN_IN', 'CLAIMED', 'OPEN', 'CLOSED', 'UNCONFIRMED', 'REFUNDED', 'PAID');

-- AlterTable
ALTER TABLE "app_billing_webhook_events" ADD COLUMN     "orderId" TEXT;

-- AlterTable
ALTER TABLE "app_user_invite_tokens" ALTER COLUMN "createdByAdminId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "app_purchase_orders" (
    "id" TEXT NOT NULL,
    "stage" "PurchaseOrderStage" NOT NULL,
    "productId" TEXT NOT NULL,
    "priceId" TEXT NOT NULL,
    "autoRenew" BOOLEAN NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" "Currency" NOT NULL,
    "periodCount" INTEGER NOT NULL,
    "periodUnit" "PeriodUnit" NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "locale" TEXT NOT NULL,
    "providerRef" TEXT,
    "secretHash" TEXT,
    "purchaseId" TEXT,
    "isAccountOpened" BOOLEAN NOT NULL DEFAULT false,
    "failureCode" TEXT,
    "checkedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "app_purchase_orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "app_purchase_orders_providerRef_key" ON "app_purchase_orders"("providerRef");

-- CreateIndex
CREATE UNIQUE INDEX "app_purchase_orders_secretHash_key" ON "app_purchase_orders"("secretHash");

-- CreateIndex
CREATE INDEX "app_purchase_orders_stage_createdAt_idx" ON "app_purchase_orders"("stage", "createdAt");

-- CreateIndex
CREATE INDEX "app_purchase_orders_createdAt_idx" ON "app_purchase_orders"("createdAt");

-- CreateIndex
CREATE INDEX "app_purchase_orders_productId_idx" ON "app_purchase_orders"("productId");

-- CreateIndex
CREATE INDEX "app_purchase_orders_priceId_idx" ON "app_purchase_orders"("priceId");

-- CreateIndex
CREATE INDEX "app_purchase_orders_purchaseId_idx" ON "app_purchase_orders"("purchaseId");

-- CreateIndex
CREATE INDEX "app_billing_webhook_events_orderId_idx" ON "app_billing_webhook_events"("orderId");

-- AddForeignKey
ALTER TABLE "app_purchase_orders" ADD CONSTRAINT "app_purchase_orders_productId_fkey" FOREIGN KEY ("productId") REFERENCES "app_products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_purchase_orders" ADD CONSTRAINT "app_purchase_orders_priceId_fkey" FOREIGN KEY ("priceId") REFERENCES "app_prices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_purchase_orders" ADD CONSTRAINT "app_purchase_orders_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "app_purchases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_billing_webhook_events" ADD CONSTRAINT "app_billing_webhook_events_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "app_purchase_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
