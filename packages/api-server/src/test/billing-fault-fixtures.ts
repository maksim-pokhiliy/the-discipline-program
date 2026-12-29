import { type AppError, TimeoutError } from "@repo/errors";

import { type BillingFixtureIds } from "./billing-helpers";
import { type BillingObservers, textOf } from "./billing-observers";
import { createNeighbour, errorOfReply, failStatements } from "./billing-run-fixtures";
import { type LedgerInvoice } from "./fake-payment";
import { createInvoicedPurchase } from "./payment-fixtures";
import { MS_PER_HOUR, PURCHASE_NOW, type PurchaseStand } from "./purchase-stand";
import { after, createInvoicedRenewal, createRenewalRecord } from "./renewal-fixtures";

export type Fault = {
  fault: string;
  stoppedBy: "OUTAGE" | "REFUSED";
  toError: () => Promise<AppError>;
};

export const FAULTS: Fault[] = [
  { fault: "a 500", stoppedBy: "OUTAGE", toError: () => errorOfReply(500) },
  { fault: "a 403", stoppedBy: "REFUSED", toError: () => errorOfReply(403) },
  {
    fault: "a timeout",
    stoppedBy: "OUTAGE",
    toError: async () => new TimeoutError("monobank did not answer in time"),
  },
];

export const failReadsOf = (
  { payment }: Pick<PurchaseStand, "payment">,
  failing: LedgerInvoice,
  error: AppError,
): void => {
  payment.hooks.beforeFetch = async (invoice) => {
    if (invoice === failing) {
      throw error;
    }
  };
};

export type Asked = { purchaseId: string; fail: (error: AppError) => void };

type AskedForm = {
  asked: string;
  create: (ids: BillingFixtureIds, stand: PurchaseStand, ageMs: number) => Promise<Asked>;
};

const createChargedNeighbour = (
  ids: BillingFixtureIds,
  stand: PurchaseStand,
  ageMs: number,
): Promise<PurchaseStand> => createNeighbour(ids, stand, { endsAt: after(PURCHASE_NOW, -ageMs) });

export const ASKED_FORMS: AskedForm[] = [
  {
    asked: "a charge with an invoice id",
    create: async (ids, stand, ageMs) => {
      const charged = await createChargedNeighbour(ids, stand, ageMs);
      const { purchase, invoice } = await createInvoicedRenewal(charged, { ageMs });

      return { purchaseId: purchase.id, fail: (error) => failReadsOf(stand, invoice, error) };
    },
  },
  {
    asked: "a charge without an invoice id",
    create: async (ids, stand, ageMs) => {
      const charged = await createChargedNeighbour(ids, stand, ageMs);
      const { id } = await createRenewalRecord(charged, { ageMs });

      return { purchaseId: id, fail: (error) => failStatements(stand, error) };
    },
  },
  {
    asked: "a page",
    create: async (ids, stand, ageMs) => {
      const reader = await createNeighbour(ids, stand, { form: "expired" });
      const expiresAt = after(PURCHASE_NOW, -ageMs);
      const { purchase, invoice } = await createInvoicedPurchase(reader, {
        createdAt: after(expiresAt, -MS_PER_HOUR),
        expiresAt,
      });

      return { purchaseId: purchase.id, fail: (error) => failReadsOf(stand, invoice, error) };
    },
  },
];

export const linesNaming = (
  { lines }: BillingObservers,
  level: "warn" | "error",
  id: string,
): string[] =>
  lines.filter((line) => line.level === level && textOf(line.data).includes(id)).map(textOf);
