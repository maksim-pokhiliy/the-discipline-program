import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import type { PurchaseState } from "../../infrastructure/payment/port";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import { type LedgerInvoice, payInvoice, refundInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  listEventsOf,
  listLiveEnrollments,
  listTransactions,
  PAID_AT,
  readSubscriptionTo,
  storedCardOf,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { readPurchase } from "../../test/storefront-fixtures";

import { recordWebhookEvent } from "./webhook-ledger";

const RECEIVED_AT = new Date(PAID_AT.getTime() + MS_PER_MINUTE);

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const createPaid = async (
  returnedCents = 0,
  autoRenew = false,
): Promise<{ stand: PurchaseStand; paid: InvoicedPurchase }> => {
  const stand = await createPurchaseStand(ids);
  const paid = await createInvoicedPurchase(stand, { autoRenew });

  payInvoice(paid.invoice, PAID_AT);

  if (returnedCents > 0) {
    refundInvoice(paid.invoice, RECEIVED_AT, returnedCents);
  }

  stand.clock.set(RECEIVED_AT);

  return { stand, paid };
};

const storeUnfinished = (
  { payment }: PurchaseStand,
  invoice: LedgerInvoice,
  told: Partial<PurchaseState>,
) => {
  const { rawBody } = payment.tell(invoice, { told });

  return recordWebhookEvent({ rawBody, state: payment.port.parseWebhook(rawBody), now: PAID_AT });
};

const readEvent = (id: string) =>
  cleanupRaw.billingWebhookEvent.findUniqueOrThrow({ where: { id } });

describe("a message that tells of returned money", () => {
  it.each([
    ["40000 when the read shows none", 40_000, 0],
    ["70000 when the read shows 40000", 70_000, 40_000],
  ])("of %s is not confirmed and grants nothing yet", async (_name, toldCents, readCents) => {
    const { stand, paid } = await createPaid(readCents);
    const message = stand.payment.tell(paid.invoice, { told: { returnedCents: toldCents } });

    expect(await outcomeOf(stand.webhook.receive(message))).toMatchObject({
      kind: "refused",
      statusCode: 502,
    });
    expect(await listEventsOf(ids, paid.invoice)).toMatchObject([
      { processedAt: null, error: "NOT_CONFIRMED" },
    ]);
    expect(await listTransactions(stand.buyer.id)).toEqual([]);
    expect(await listLiveEnrollments(stand.buyer.id)).toEqual([]);
    expect(await readPurchase(paid.purchase.id)).toEqual(paid.purchase);
  });

  it("is applied by the read when that shows more", async () => {
    const { stand, paid } = await createPaid(70_000);

    await stand.webhook.receive(
      stand.payment.tell(paid.invoice, { told: { returnedCents: 40_000 } }),
    );

    expect(await listTransactions(stand.buyer.id)).toMatchObject([
      { kind: "ONE_OFF" },
      { kind: "REFUND", amountCents: 70_000 },
    ]);
    expect(await listEventsOf(ids, paid.invoice)).toMatchObject([
      { processedAt: expect.any(Date), error: null },
    ]);
  });
});

describe("an unfinished message of a refund that the read does not show yet", () => {
  it.each([
    ["in part", { returnedCents: 40_000 }, 40_000],
    ["in full", { status: "REFUNDED", returnedCents: 120_000 }, 120_000],
  ] as const)(
    "%s stays unfinished by a success, and is finished once the read shows it",
    async (_name, told, returnedCents) => {
      const { stand, paid } = await createPaid();
      const message = stand.payment.tell(paid.invoice, { told });

      expect(await outcomeOf(stand.webhook.receive(message))).toMatchObject({ statusCode: 502 });

      const [unfinished] = await listEventsOf(ids, paid.invoice);
      const eventId = unfinished?.id ?? "";

      stand.clock.advance(MS_PER_MINUTE);
      await Promise.allSettled([stand.webhook.receive(stand.payment.tell(paid.invoice))]);

      expect(await listTransactions(stand.buyer.id)).toMatchObject([{ kind: "ONE_OFF" }]);
      expect(await readEvent(eventId)).toMatchObject({ processedAt: null });

      refundInvoice(paid.invoice, stand.clock.now(), returnedCents);
      stand.clock.advance(MS_PER_MINUTE);
      await stand.webhook.receive(message);

      expect(await listTransactions(stand.buyer.id)).toMatchObject([
        { kind: "ONE_OFF" },
        { kind: "REFUND", amountCents: returnedCents },
      ]);
      expect(await readEvent(eventId)).toMatchObject({ processedAt: expect.any(Date) });
    },
  );

  it("of a foreign invoice does not hold back the messages of ours", async () => {
    const { stand, paid } = await createPaid();
    const foreign = stand.payment.addInvoice(paid.invoice.input);

    await storeUnfinished(stand, foreign, { status: "REFUNDED", returnedCents: 120_000 });

    const { id } = await storeUnfinished(stand, paid.invoice, {
      status: "PROCESSING",
      returnedCents: null,
    });

    await stand.webhook.receive(stand.payment.tell(paid.invoice));

    expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
    expect(await readEvent(id)).toMatchObject({ processedAt: expect.any(Date) });
  });
});

describe("a message that tells of a stored card", () => {
  it("is worked when the read shows no card, which is then missing", async () => {
    const { stand, paid } = await createPaid(0, true);
    const message = stand.payment.tell(paid.invoice, {
      told: { storedCard: storedCardOf(stand.buyer.id) },
    });
    const { linesOf } = observeBilling();

    await stand.webhook.receive(message);

    expect(await readSubscriptionTo(stand.buyer.id, stand.onSale)).toMatchObject({
      status: "ACTIVE",
      autoRenew: true,
      cardToken: null,
    });
    expect(linesOf("billing.payment.card_missing")).toHaveLength(1);
    expect(await listEventsOf(ids, paid.invoice)).toMatchObject([
      { processedAt: expect.any(Date), error: null },
    ]);
  });
});
