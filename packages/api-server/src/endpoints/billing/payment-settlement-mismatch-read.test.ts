import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { type LedgerInvoice, payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { createInvoicedRenewal, createSubscriber } from "../../test/renewal-fixtures";
import { settleByRead } from "../../test/settlement-doors";

import { recordWebhookEvent } from "./webhook-ledger";

const OTHER_AMOUNT_CENTS = 777;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const receiveUnfinished = async (
  { payment, clock }: PurchaseStand,
  invoice: LedgerInvoice,
): Promise<string> => {
  const now = clock.now();
  const { rawBody } = payment.tell(invoice, { told: { modifiedAt: now } });
  const { id } = await recordWebhookEvent({
    rawBody,
    state: payment.port.parseWebhook(rawBody),
    now,
  });

  return id;
};

describe("an invoice of another amount than its charge", () => {
  it("finishes the messages received before its read and not one that came during it", async () => {
    const { stand } = await createSubscriber(ids);
    const charge = await createInvoicedRenewal(stand);
    const { purchase, invoice } = charge;
    const during: string[] = [];

    payInvoice(invoice, stand.clock.now());
    invoice.facts = { ...invoice.facts, amountCents: OTHER_AMOUNT_CENTS };

    const earlier = await receiveUnfinished(stand, invoice);

    stand.payment.hooks.beforeFetch = async () => {
      stand.clock.advance(MS_PER_MINUTE);
      during.push(await receiveUnfinished(stand, invoice));
      stand.clock.advance(MS_PER_MINUTE);
    };

    expect(await settleByRead(stand, charge)).toBe("INVOICE_MISMATCH");
    expect(
      await cleanupRaw.billingWebhookEvent.findMany({
        where: { purchaseId: purchase.id },
        orderBy: { receivedAt: "asc" },
      }),
    ).toMatchObject([
      { id: earlier, processedAt: expect.any(Date), error: "INVOICE_MISMATCH" },
      { id: during[0], processedAt: null, error: null },
    ]);
  });
});
