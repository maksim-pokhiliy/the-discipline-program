import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { createUnansweredCharge, runHourly, runOf } from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  listEventsOf,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { readPurchase } from "../../test/storefront-fixtures";
import { loseMessage } from "../../test/unfinished-messages";

const OTHER_AMOUNT_CENTS = 777;
const HOURS_OF_THREE_DAYS = 72;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const RECORDS: [
  name: string,
  create: () => Promise<InvoicedPurchase & { stand: PurchaseStand }>,
][] = [
  [
    "a page",
    async () => {
      const stand = await createPurchaseStand(ids);

      return { stand, ...(await createInvoicedPurchase(stand)) };
    },
  ],
  ["a charge", () => createUnansweredCharge(ids, { ageMs: MS_PER_HOUR })],
];

describe("an unfinished message about an invoice that does not match its record", () => {
  it.each(RECORDS)(
    "is finished by the run and not asked about again: %s",
    async (_name, create) => {
      const { stand, purchase, invoice } = await create();

      payInvoice(invoice, stand.clock.now());
      invoice.facts = { ...invoice.facts, amountCents: OTHER_AMOUNT_CENTS };
      await loseMessage(stand, invoice);
      expect(await listEventsOf(ids, invoice)).toMatchObject([{ processedAt: null }]);

      stand.clock.advance(MS_PER_MINUTE);

      const readsBefore = stand.payment.countCalls("fetchPurchase");

      await runOf(stand);

      expect(await listEventsOf(ids, invoice)).toMatchObject([{ processedAt: expect.any(Date) }]);
      expect(await readPurchase(purchase.id)).toMatchObject({
        stage: "UNCONFIRMED",
        failureCode: "MISMATCH",
      });
      expect(stand.payment.countCalls("fetchPurchase")).toBe(readsBefore + 1);

      await runHourly(stand, HOURS_OF_THREE_DAYS);
      expect(stand.payment.countCalls("fetchPurchase")).toBe(readsBefore + 1);
    },
  );
});
