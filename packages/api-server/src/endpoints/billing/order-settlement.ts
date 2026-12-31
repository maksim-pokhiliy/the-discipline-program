import { notImplemented } from "../../utils";

import {
  type SettlementDeps,
  type SettlementOutcome,
  type SettlementTarget,
} from "./payment-settlement";

export const settleOrder = async (
  _deps: SettlementDeps,
  _target: SettlementTarget,
): Promise<SettlementOutcome> => notImplemented("settleOrder");
