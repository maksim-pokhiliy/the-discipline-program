import { type Purchase, type User } from "@prisma/client";

import { type StartPurchaseResponse } from "@repo/contracts/billing/purchase";

import { type BillingPurchaseApi, createBillingPurchaseApi } from "../endpoints/billing/purchase";
import { type BillingWebhookApi, createBillingWebhookApi } from "../endpoints/billing/webhook";

import { type BillingFixtureIds, createTrackedBuyer } from "./billing-helpers";
import { type Clock, createClock } from "./concurrency";
import { createFakePayment, type FakePayment, type LedgerInvoice } from "./fake-payment";
import { createProductOnSale, listPurchases, type ProductOnSale } from "./storefront-fixtures";

export const PURCHASE_NOW = new Date("2027-03-10T12:00:00.000Z");
export const MS_PER_SECOND = 1_000;
export const MS_PER_MINUTE = 60_000;
export const MS_PER_HOUR = 3_600_000;
export const MS_PER_DAY = 86_400_000;

const INVOICE_LIFE_MARGIN_MS = 30 * MS_PER_SECOND;

export const endOfLifeOf = ({ expiresAt }: Pick<Purchase, "expiresAt">): Date =>
  new Date(expiresAt.getTime() + INVOICE_LIFE_MARGIN_MS);

export type PurchaseStand = {
  api: BillingPurchaseApi;
  webhook: BillingWebhookApi;
  payment: FakePayment;
  clock: Clock;
  buyer: User;
  onSale: ProductOnSale;
};

export const createPurchaseStand = async (
  ids: BillingFixtureIds,
  onSale?: ProductOnSale,
): Promise<PurchaseStand> => {
  const clock = createClock(PURCHASE_NOW);
  const payment = createFakePayment(clock.now);
  const deps = { getPayment: () => payment.port, now: clock.now };

  return {
    api: createBillingPurchaseApi(deps),
    webhook: createBillingWebhookApi(deps),
    payment,
    clock,
    buyer: await createTrackedBuyer(ids),
    onSale: onSale ?? (await createProductOnSale(ids)),
  };
};

export type OpenedPage = {
  answer: StartPurchaseResponse;
  invoice: LedgerInvoice;
  purchase: Purchase;
};

export const openPage = async (
  { api, payment, clock, buyer, onSale }: PurchaseStand,
  autoRenew = false,
): Promise<OpenedPage> => {
  const answer = await api.start(buyer.id, { priceId: onSale.price.id, autoRenew });
  const invoice = payment.invoiceAt(answer.pageUrl);
  const purchase = (await listPurchases(buyer.id)).find(
    ({ providerRef }) => providerRef === invoice.providerRef,
  );

  if (purchase === undefined) {
    throw new Error("no purchase record holds the invoice of the page that was handed out");
  }

  clock.advance(MS_PER_MINUTE);

  return { answer, invoice, purchase };
};
