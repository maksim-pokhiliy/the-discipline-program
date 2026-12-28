import {
  type StartPurchaseRequest,
  type StartPurchaseResponse,
} from "@repo/contracts/billing/purchase";

import { notImplemented } from "../../utils";

export const grantFreeProduct = async (
  _userId: string,
  _request: StartPurchaseRequest,
  _now: Date,
): Promise<StartPurchaseResponse> => notImplemented("grantFreeProduct");
