import { notImplemented } from "../../../utils";
import { type TxClient } from "../_shared";

export type BoardAthleteInput = {
  athleteId: string;
  planId: string;
  enrolledById: string;
  boardedOn: Date;
  copiedFromPlanId: string | null;
  isReopening: boolean;
  subscriptionId: string | null;
};

export type PersonalCopyQuery = {
  athleteId: string;
  sourcePlanId: string;
};

export const boardAthlete = async (
  _tx: TxClient,
  _input: BoardAthleteInput,
): Promise<{ enrollmentId: string }> => notImplemented("boardAthlete");

export const findPersonalCopy = async (
  _tx: TxClient,
  _query: PersonalCopyQuery,
): Promise<{ planId: string } | null> => notImplemented("findPersonalCopy");
