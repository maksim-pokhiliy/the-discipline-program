import { type TxClient } from "../../db/tx";
import { notImplemented } from "../../utils";

export type AddressOwner =
  | { kind: "NOBODY" }
  | { kind: "ATHLETE_WITHOUT_PASSWORD"; userId: string }
  | { kind: "WITH_PASSWORD"; userId: string }
  | { kind: "OUT_OF_REACH"; userId: string };

export const readAddressOwner = async (
  _client: Pick<TxClient, "$queryRaw">,
  _email: string,
): Promise<AddressOwner> => notImplemented("readAddressOwner");

export const createPendingAthleteInTx = async (
  _tx: TxClient,
  _athlete: { email: string; name: string },
): Promise<{ userId: string; isCreated: boolean }> => notImplemented("createPendingAthleteInTx");

export const moveAddressInTx = async (
  _tx: TxClient,
  _move: { userId: string; from: string; to: string },
): Promise<"MOVED" | "NOT_EXPECTED_ACCOUNT" | "ADDRESS_TAKEN"> => notImplemented("moveAddressInTx");
