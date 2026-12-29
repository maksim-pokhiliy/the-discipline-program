import { type Subscription } from "@prisma/client";

import { type TxClient } from "../../db/tx";

import { type SaleRefusal } from "./purchase-rules";
import {
  findSoldTerms,
  readRenewed,
  type RenewedSubscription,
  type SoldTerms,
} from "./renewal-reads";
import { isClosedForGood, isInGrace } from "./renewal-rules";

export type GraceTerms = SoldTerms & { refusal: SaleRefusal | null };

export type Grace = { terms: GraceTerms | null; renewed: RenewedSubscription };

const closedRefusalOf = ({
  product,
  programs,
}: Pick<RenewedSubscription, "product" | "programs">): SaleRefusal | null => {
  if (!isClosedForGood(product, programs)) {
    return null;
  }

  if (product.deletedAt !== null) {
    return "PRODUCT_INACTIVE";
  }

  return programs.length === 0 ? "NO_PLAN" : "PLAN_NOT_DELIVERABLE";
};

export const readGrace = async (
  client: Pick<TxClient, "purchase" | "subscription">,
  subscription: Pick<
    Subscription,
    "id" | "userId" | "productId" | "provider" | "status" | "graceEndsAt"
  >,
  now: Date,
): Promise<Grace | null> => {
  if (!isInGrace(subscription, now)) {
    return null;
  }

  const renewed = await readRenewed(client, subscription);
  const sold = await findSoldTerms(client, subscription);

  return { renewed, terms: sold === null ? null : { ...sold, refusal: closedRefusalOf(renewed) } };
};

export const readGraceTerms = async (
  client: Pick<TxClient, "purchase" | "subscription">,
  { userId, productId }: Pick<Subscription, "userId" | "productId">,
  now: Date,
): Promise<GraceTerms | null> => {
  const subscription = await client.subscription.findUnique({
    where: { userId_productId: { userId, productId } },
  });

  const grace = subscription === null ? null : await readGrace(client, subscription, now);

  return grace?.terms ?? null;
};
