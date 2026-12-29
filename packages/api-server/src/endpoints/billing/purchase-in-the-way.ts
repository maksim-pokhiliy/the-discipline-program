import { type Prisma, type Purchase, type PurchaseStage } from "@prisma/client";

import { InternalServerError } from "@repo/errors";

import { prisma } from "../../db/client";
import { type TxClient } from "../../db/tx";
import { withMappedErrors } from "../../utils";

const CLAIM_MS = 30_000;
const STAGES_IN_THE_WAY: PurchaseStage[] = ["CLAIMED", "OPEN"];

const OLDEST_FIRST = [
  { createdAt: "asc" },
  { id: "asc" },
] satisfies Prisma.PurchaseOrderByWithRelationInput[];

export type OpenPurchase = Pick<Purchase, "id" | "expiresAt"> & {
  providerRef: string;
  pageUrl: string;
};

export const toOpenPurchase = ({ id, expiresAt, providerRef, pageUrl }: Purchase): OpenPurchase => {
  if (providerRef === null || pageUrl === null) {
    throw new InternalServerError("An open purchase has no invoice", { id });
  }

  return { id, expiresAt, providerRef, pageUrl };
};

const readProductsSharing = async (
  client: Pick<TxClient, "productPlan">,
  boughtProductId: string,
  boughtPlans: { planId: string }[],
): Promise<string[]> => {
  const bindings = await client.productPlan.findMany({
    where: { planId: { in: boughtPlans.map(({ planId }) => planId) } },
    distinct: ["productId"],
    select: { productId: true },
  });

  return [boughtProductId, ...bindings.map(({ productId }) => productId)];
};

export const readPurchasesInTheWay = async (
  tx: TxClient,
  userId: string,
  boughtProductId: string,
  boughtPlans: { planId: string }[],
  now: Date,
): Promise<Purchase[]> => {
  const productId = { in: await readProductsSharing(tx, boughtProductId, boughtPlans) };

  await tx.purchase.updateMany({
    where: {
      userId,
      productId,
      stage: "CLAIMED",
      kind: { not: "RENEWAL" },
      createdAt: { lte: new Date(now.getTime() - CLAIM_MS) },
    },
    data: { stage: "UNCONFIRMED" },
  });

  return tx.purchase.findMany({
    where: { userId, productId, stage: { in: STAGES_IN_THE_WAY } },
    orderBy: OLDEST_FIRST,
  });
};

const readProductsSharingWith = async (askedProductId: string): Promise<string[]> => {
  const askedPlans = await prisma.productPlan.findMany({
    where: { productId: askedProductId },
    select: { planId: true },
  });

  return readProductsSharing(prisma, askedProductId, askedPlans);
};

export const readProductsInTheWay = (askedProductId: string): Promise<string[]> =>
  withMappedErrors(readProductsSharingWith(askedProductId), "Product plan");

export const readOpenPurchasesInTheWay = async (
  userId: string,
  askedProductId: string,
): Promise<OpenPurchase[]> => {
  const productId = { in: await readProductsInTheWay(askedProductId) };
  const open = await withMappedErrors(
    prisma.purchase.findMany({
      where: { userId, stage: "OPEN", productId },
      orderBy: OLDEST_FIRST,
    }),
    "Purchase",
  );

  return open.map(toOpenPurchase);
};
