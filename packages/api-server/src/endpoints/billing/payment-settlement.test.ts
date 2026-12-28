import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { Currency } from "@repo/contracts/common";
import { BadGatewayError } from "@repo/errors";

import type { PurchaseStatus } from "../../infrastructure/payment/port";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import { type InvoiceFacts, payInvoice, refundInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  CARD_TOKEN,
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

import { decryptCardToken } from "./card-token-cipher";
import { recordWebhookEvent } from "./webhook-ledger";

const RECEIVED_AT = new Date(PAID_AT.getTime() + MS_PER_MINUTE);
const MISMATCH = "INVOICE_MISMATCH";

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const createPaid = async (
  autoRenew = false,
): Promise<{ stand: PurchaseStand; paid: InvoicedPurchase }> => {
  const stand = await createPurchaseStand(ids);
  const paid = await createInvoicedPurchase(stand, { autoRenew });

  payInvoice(paid.invoice, PAID_AT, autoRenew ? storedCardOf(stand.buyer.id) : null);
  stand.clock.set(RECEIVED_AT);

  return { stand, paid };
};

const expectNothingGranted = async (
  { buyer, onSale }: PurchaseStand,
  { purchase }: InvoicedPurchase,
): Promise<void> => {
  expect(await listTransactions(buyer.id)).toEqual([]);
  expect(await readSubscriptionTo(buyer.id, onSale)).toBeNull();
  expect(await listLiveEnrollments(buyer.id)).toEqual([]);
  expect(await readPurchase(purchase.id)).toEqual(purchase);
};

describe("the card of a settled payment", () => {
  it("is the one our own status read names and not the message's", async () => {
    const { stand, paid } = await createPaid(true);
    const message = stand.payment.tell(paid.invoice, {
      told: { storedCard: storedCardOf(stand.buyer.id, "synthetic-card-token-of-the-body") },
    });

    await stand.webhook.receive(message);

    const cardToken = (await readSubscriptionTo(stand.buyer.id, stand.onSale))?.cardToken ?? "";

    expect(cardToken).not.toBe("");
    expect(decryptCardToken(cardToken, stand.buyer.id)).toBe(CARD_TOKEN);
  });
});

const DIFFERENCES: [name: string, facts: InvoiceFacts][] = [
  ["amount", { amountCents: 1 }],
  ["currency", { currency: Currency.USD }],
  ["reference", { reference: "clz00000000000000000pur9" }],
  ["absent reference", { reference: null }],
  ["invoice id", { providerRef: "test-invoice-of-somebody-else" }],
];

describe("an invoice that is not the one we recorded", () => {
  it.each(DIFFERENCES)("grants nothing by its %s and is reported once", async (_name, facts) => {
    const { stand, paid } = await createPaid();
    const message = stand.payment.tell(paid.invoice);
    const { reports, linesOf } = observeBilling();

    paid.invoice.facts = { ...paid.invoice.facts, ...facts };
    await stand.webhook.receive(message);

    expect(await listEventsOf(ids, paid.invoice)).toMatchObject([
      { processedAt: expect.any(Date), error: MISMATCH },
    ]);
    expect(reports).toHaveLength(1);
    expect(linesOf("billing.webhook.mismatch")).toHaveLength(1);
    await expectNothingGranted(stand, paid);
  });

  it("grants nothing by a second invoice that names our purchase", async () => {
    const { stand, paid } = await createPaid();
    const second = stand.payment.addInvoice(paid.invoice.input);
    const { reports } = observeBilling();

    payInvoice(second, PAID_AT);
    await stand.webhook.receive(stand.payment.tell(second));

    expect(await listEventsOf(ids, second)).toMatchObject([
      { processedAt: expect.any(Date), error: MISMATCH },
    ]);
    expect(reports).toHaveLength(1);
    await expectNothingGranted(stand, paid);
  });
});

const READ_BEHIND: [told: PurchaseStatus, read: PurchaseStatus][] = [
  ["SUCCEEDED", "AWAITING_PAYMENT"],
  ["SUCCEEDED", "PROCESSING"],
  ["SUCCEEDED", "HELD"],
  ["SUCCEEDED", "FAILED"],
  ["REFUNDED", "SUCCEEDED"],
];

describe("a message that our own status read does not repeat", () => {
  it.each(READ_BEHIND)("told %s and read %s grants nothing yet", async (told, read) => {
    const { stand, paid } = await createPaid();
    const message = stand.payment.tell(paid.invoice, { told: { status: told } });

    paid.invoice.status = read;

    expect(await outcomeOf(stand.webhook.receive(message))).toMatchObject({
      kind: "refused",
      statusCode: 502,
    });
    expect(await listEventsOf(ids, paid.invoice)).toMatchObject([
      { processedAt: null, error: "NOT_CONFIRMED" },
    ]);
    await expectNothingGranted(stand, paid);
  });

  it("told SUCCEEDED and read REFUNDED records the payment and the refund", async () => {
    const { stand, paid } = await createPaid();
    const message = stand.payment.tell(paid.invoice);

    refundInvoice(paid.invoice, RECEIVED_AT);
    await stand.webhook.receive(message);

    expect(await listTransactions(stand.buyer.id)).toMatchObject([
      { kind: "ONE_OFF", paidAt: PAID_AT, periodStart: null, periodEnd: null },
      { kind: "REFUND", paidAt: RECEIVED_AT, amountCents: paid.purchase.amountCents },
    ]);
    expect(await listEventsOf(ids, paid.invoice)).toMatchObject([
      { processedAt: expect.any(Date), error: null },
    ]);
  });
});

describe("the error of an unfinished message", () => {
  it.each([
    [
      "an error of ours",
      new BadGatewayError(`provider said ${CARD_TOKEN}`, { cardToken: CARD_TOKEN }),
      "BAD_GATEWAY",
    ],
    ["any other error", new Error(`provider said ${CARD_TOKEN}`), "INTERNAL_SERVER_ERROR"],
  ])("is a code alone after %s", async (_name, error, code) => {
    const { stand, paid } = await createPaid();

    stand.payment.hooks.beforeFetch = async () => {
      throw error;
    };

    await expect(stand.webhook.receive(stand.payment.tell(paid.invoice))).rejects.toThrow();
    expect(await listEventsOf(ids, paid.invoice)).toMatchObject([
      { processedAt: null, error: code },
    ]);
  });
});

describe("the status read of a settlement", () => {
  it("is made with no transaction open and the athlete's lock free", async () => {
    const { stand, paid } = await createPaid();
    const seen: unknown[] = [];

    stand.payment.hooks.beforeFetch = async () => {
      const [state] = await cleanupRaw.$queryRaw<unknown[]>`
        select pg_try_advisory_xact_lock(hashtext(${`billing-purchase:${stand.buyer.id}`})) as "isLockFree",
          (select count(*)::int from pg_stat_activity
            where datname = current_database() and state like 'idle in transaction%') as "openTransactions"`;

      seen.push(state);
    };

    await stand.webhook.receive(stand.payment.tell(paid.invoice));

    expect(seen).toEqual([{ isLockFree: true, openTransactions: 0 }]);
  });
});

describe("a settled purchase", () => {
  it("finishes its earlier messages and not the one that came after the read began", async () => {
    const { stand, paid } = await createPaid();
    const { purchase, invoice } = paid;
    const storeUnfinished = (receivedAt: Date) => {
      const { rawBody } = stand.payment.tell(invoice, {
        told: { status: "PROCESSING", modifiedAt: receivedAt, returnedCents: null },
      });
      const state = stand.payment.port.parseWebhook(rawBody);

      return recordWebhookEvent({ rawBody, state, now: receivedAt });
    };
    const earlier = await storeUnfinished(PAID_AT);
    const later: { id?: string } = {};

    stand.payment.hooks.beforeFetch = async () => {
      stand.clock.advance(MS_PER_MINUTE);
      later.id = (await storeUnfinished(stand.clock.now())).id;
      stand.clock.advance(MS_PER_MINUTE);
    };
    await stand.webhook.receive(stand.payment.tell(invoice));

    const events = await cleanupRaw.billingWebhookEvent.findMany({
      where: { purchaseId: purchase.id, processedAt: null },
    });

    expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
    expect(later.id).toEqual(expect.any(String));
    expect(later.id).not.toBe(earlier.id);
    expect(events.map(({ id }) => id)).toEqual([later.id]);
  });
});
