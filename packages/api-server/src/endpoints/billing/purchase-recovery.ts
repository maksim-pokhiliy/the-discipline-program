import { notImplemented } from "../../utils";

import { type SettlementDeps } from "./payment-settlement";

export const recoverUnappliedPurchases = async (
  _deps: SettlementDeps,
  _userId: string,
  _askedProductId: string,
): Promise<{ isAskedProductPaid: boolean }> => notImplemented("recoverUnappliedPurchases");
