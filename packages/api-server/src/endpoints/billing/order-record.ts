import { type PurchaseOrder } from "@prisma/client";

import { notImplemented } from "../../utils";

export const pageEndOf = (_order: Pick<PurchaseOrder, "createdAt">): Date =>
  notImplemented("pageEndOf");
