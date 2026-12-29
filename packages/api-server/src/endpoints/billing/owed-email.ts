import { type Subscription } from "@prisma/client";

import { type TxClient } from "../../db/tx";
import { notImplemented } from "../../utils";

import {
  type CanceledFacts,
  type ChargeFailedFacts,
  type ClosedFacts,
  type EndsSoonFacts,
  type LastDayFacts,
  type PaidFacts,
  type ProgramClosedFacts,
} from "./owed-email-facts";

export type BillingEmailEvent =
  | { kind: "ACTIVE" | "RENEWED"; purchaseId: string; facts: PaidFacts }
  | { kind: "CHARGE_FAILED"; graceEndsAt: Date; facts: ChargeFailedFacts }
  | { kind: "LAST_DAY"; graceEndsAt: Date; facts: LastDayFacts }
  | { kind: "CLOSED"; graceEndsAt: Date; facts: ClosedFacts }
  | { kind: "CANCELED"; periodEnd: Date; facts: CanceledFacts }
  | { kind: "ENDS_SOON"; periodEnd: Date; facts: EndsSoonFacts }
  | { kind: "PROGRAM_CLOSED"; periodEnd: Date; facts: ProgramClosedFacts };

export const oweEmail = async (
  _tx: TxClient,
  _subscription: Subscription,
  _event: BillingEmailEvent,
  _now: Date,
): Promise<void> => notImplemented("oweEmail");
