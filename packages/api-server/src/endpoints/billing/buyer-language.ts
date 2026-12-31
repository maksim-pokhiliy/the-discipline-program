import { type Purchase } from "@prisma/client";

import { type TxClient } from "../../db/tx";

export const rememberBuyerLanguage = async (
  _tx: TxClient,
  _purchase: Pick<Purchase, "id" | "userId">,
): Promise<void> => {
  throw new Error("rememberBuyerLanguage is not implemented");
};
