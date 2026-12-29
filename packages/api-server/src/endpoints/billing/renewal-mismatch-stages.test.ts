import { afterEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling, textOf } from "../../test/billing-observers";
import { payInvoice } from "../../test/fake-payment";
import { type InvoicedPurchase, listTransactions } from "../../test/payment-fixtures";
import { MS_PER_HOUR, MS_PER_MINUTE } from "../../test/purchase-stand";
import {
  after,
  createInvoicedRenewal,
  createPaidRenewal,
  createSubscriber,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { SETTLEMENT_DOORS } from "../../test/settlement-doors";
import { readPurchase, readSubscription } from "../../test/storefront-fixtures";

const OTHER_AMOUNT_CENTS = 777;

const ids = createBillingFixtureIds();

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createCharge =
  (options: Parameters<typeof createInvoicedRenewal>[1]) =>
  ({ stand }: Subscriber): Promise<InvoicedPurchase> =>
    createInvoicedRenewal(stand, { ageMs: MS_PER_HOUR, ...options });

const createPaid = ({ stand, subscription }: Subscriber): Promise<InvoicedPurchase> =>
  createPaidRenewal(stand, subscription.id, {
    paidAt: after(stand.clock.now(), -MS_PER_HOUR),
    periodStart: subscription.currentPeriodStart,
    periodEnd: subscription.currentPeriodEnd,
  });

const RECORDS: [name: string, create: (subscriber: Subscriber) => Promise<InvoicedPurchase>][] = [
  ["a closed charge", createCharge({ stage: "CLOSED", failureCode: "59" })],
  ["a charge that waits for a person", createCharge({ stage: "UNCONFIRMED" })],
  ["a claimed charge with a failure code", createCharge({ failureCode: "HTTP_400" })],
  ["a paid charge", createPaid],
];

const CASES = RECORDS.flatMap(([record, create]) =>
  SETTLEMENT_DOORS.map(([door, settle]) => ({ record, create, door, settle })),
);

describe("a paid invoice of another amount than its charge", () => {
  it.each(CASES)(
    "is reported once and buys nothing: $record, $door",
    async ({ create, settle }) => {
      const subscriber = await createSubscriber(ids);
      const { stand, subscription } = subscriber;
      const charge = await create(subscriber);
      const payments = await listTransactions(stand.buyer.id);
      const { stage } = await readPurchase(charge.purchase.id);
      const { reports } = observeBilling();

      payInvoice(charge.invoice, stand.clock.now());
      charge.invoice.facts = { ...charge.invoice.facts, amountCents: OTHER_AMOUNT_CENTS };
      stand.clock.advance(MS_PER_MINUTE);
      await settle(stand, charge);

      expect(reports).toHaveLength(1);
      expect(textOf(reports)).toContain(charge.purchase.id);
      expect(await readSubscription(subscription.id)).toEqual(subscription);
      expect(await listTransactions(stand.buyer.id)).toEqual(payments);
      expect((await readPurchase(charge.purchase.id)).stage === "PAID").toBe(stage === "PAID");
    },
  );
});
