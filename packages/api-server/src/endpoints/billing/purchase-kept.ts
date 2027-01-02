import { type Purchase, type PurchaseOrder } from "@prisma/client";

import { type TxClient } from "../../db/tx";

export const isReturnedInFull = async (
  client: Pick<TxClient, "transaction">,
  { providerRef, amountCents }: Pick<Purchase, "providerRef" | "amountCents">,
): Promise<boolean> => {
  if (providerRef === null) {
    return false;
  }

  const refund = await client.transaction.findUnique({
    where: {
      provider_providerTxId_kind: {
        provider: "MONOBANK",
        providerTxId: providerRef,
        kind: "REFUND",
      },
    },
    select: { amountCents: true },
  });

  return refund !== null && refund.amountCents >= amountCents;
};

export const findKeptPurchase = async (
  client: Pick<TxClient, "purchase" | "transaction">,
  userId: string,
): Promise<Purchase | null> => {
  const paid = await client.purchase.findMany({
    where: { userId, stage: "PAID", amountCents: { gt: 0 } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });

  for (const purchase of paid) {
    if (!(await isReturnedInFull(client, purchase))) {
      return purchase;
    }
  }

  return null;
};

export type OrderStanding = "NOT_HIS" | "PAID" | "OPENABLE";

export const standingOf = async (
  client: Pick<TxClient, "transaction">,
  order: (Pick<PurchaseOrder, "stage"> & { purchase: Purchase | null }) | null,
  userId: string,
): Promise<OrderStanding> => {
  if (order?.stage !== "SIGN_IN" || (order.purchase !== null && order.purchase.userId !== userId)) {
    return "NOT_HIS";
  }

  const { purchase } = order;
  const isKept = purchase?.stage === "PAID" && !(await isReturnedInFull(client, purchase));

  return isKept ? "PAID" : "OPENABLE";
};
