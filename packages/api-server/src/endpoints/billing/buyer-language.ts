import { type Purchase } from "@prisma/client";

import { type TxClient } from "../../db/tx";
import { holdLiveLinksInTx } from "../iam/account-by-email";
import { lockAccountLinks } from "../iam/invite-token";

export const rememberBuyerLanguage = async (
  tx: TxClient,
  { id: purchaseId, userId }: Pick<Purchase, "id" | "userId">,
): Promise<void> => {
  const order = await tx.purchaseOrder.findFirst({
    where: { purchaseId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { locale: true },
  });

  if (order === null) {
    return;
  }

  const { locale } = order;

  await lockAccountLinks(tx, userId);
  await holdLiveLinksInTx(tx, userId);
  await tx.user.updateMany({
    where: { id: userId, deletedAt: null, OR: [{ locale: null }, { locale: { not: locale } }] },
    data: { locale },
  });
};
