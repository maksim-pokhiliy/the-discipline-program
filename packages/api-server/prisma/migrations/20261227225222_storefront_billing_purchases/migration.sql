SET LOCAL lock_timeout = '5s';

-- CreateEnum
CREATE TYPE "PurchaseKind" AS ENUM ('NEW', 'EXTENSION', 'PAY_NOW');

-- CreateEnum
CREATE TYPE "PurchaseStage" AS ENUM ('CLAIMED', 'OPEN', 'UNCONFIRMED', 'CLOSED', 'PAID');

-- CreateTable
CREATE TABLE "app_purchases" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "priceId" TEXT NOT NULL,
    "kind" "PurchaseKind" NOT NULL,
    "autoRenew" BOOLEAN NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "currency" "Currency" NOT NULL,
    "periodCount" INTEGER NOT NULL,
    "periodUnit" "PeriodUnit" NOT NULL,
    "stage" "PurchaseStage" NOT NULL,
    "providerRef" TEXT,
    "pageUrl" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "app_purchases_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "app_purchases_providerRef_key" ON "app_purchases"("providerRef");

-- CreateIndex
CREATE INDEX "app_purchases_userId_stage_idx" ON "app_purchases"("userId", "stage");

-- CreateIndex
CREATE INDEX "app_purchases_productId_idx" ON "app_purchases"("productId");

-- CreateIndex
CREATE INDEX "app_purchases_priceId_idx" ON "app_purchases"("priceId");

-- AddForeignKey
ALTER TABLE "app_purchases" ADD CONSTRAINT "app_purchases_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_purchases" ADD CONSTRAINT "app_purchases_productId_fkey" FOREIGN KEY ("productId") REFERENCES "app_products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_purchases" ADD CONSTRAINT "app_purchases_priceId_fkey" FOREIGN KEY ("priceId") REFERENCES "app_prices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
