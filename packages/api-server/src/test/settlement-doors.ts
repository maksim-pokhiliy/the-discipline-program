import { settlePayment } from "../endpoints/billing/payment-settlement";

import type { InvoicedPurchase } from "./payment-fixtures";
import type { PurchaseStand } from "./purchase-stand";

export type SettlementDoor = (stand: PurchaseStand, invoiced: InvoicedPurchase) => Promise<unknown>;

export const settleByRead: SettlementDoor = ({ payment, clock }, { purchase, invoice }) =>
  settlePayment(
    { payment: payment.port, now: clock.now },
    {
      purchaseId: purchase.id,
      providerRef: invoice.providerRef,
      toldStatus: null,
      toldReturnedCents: 0,
    },
  );

export const settleByMessage: SettlementDoor = ({ payment, webhook }, { invoice }) =>
  webhook.receive(payment.tell(invoice));

export const SETTLEMENT_DOORS: [name: string, settle: SettlementDoor][] = [
  ["read by the run", settleByRead],
  ["told by a message", settleByMessage],
];
