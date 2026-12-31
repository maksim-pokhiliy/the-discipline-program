import { type TxClient } from "../../db/tx";

import { type LockBudget } from "./lock-budget";

type ChangeAddressInput = { userId: string; actorId: string; to: string; budget: LockBudget };

export type AddressChange = { link: { plainToken: string; expiresAt: Date } | null };

export const changeAddressInTx = async (
  _tx: TxClient,
  _input: ChangeAddressInput,
): Promise<AddressChange | null> => {
  throw new Error("changeAddressInTx is not implemented");
};
