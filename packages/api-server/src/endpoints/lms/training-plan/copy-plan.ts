import { notImplemented } from "../../../utils";
import { type TxClient } from "../_shared";

export type CopyPlanInput = {
  sourcePlanId: string;
  name: string;
  boardedOn: Date;
};

export const copyPlanForAthlete = async (
  _tx: TxClient,
  _input: CopyPlanInput,
): Promise<{ planId: string }> => notImplemented("copyPlanForAthlete");
