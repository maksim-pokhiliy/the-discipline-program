import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import {
  type AppError,
  BadGatewayError,
  PaymentsUnavailableError,
  TimeoutError,
} from "@repo/errors";

import type { PaymentPort, PurchaseStatus, SignedWebhook } from "../../infrastructure/payment/port";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import { payInvoice } from "../../test/fake-payment";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  listEventsOf,
  listLiveEnrollments,
  listTransactions,
  PAID_AT,
  PAID_PERIOD_END,
  readSubscriptionTo,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  endOfLifeOf,
  MS_PER_MINUTE,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { readPurchase } from "../../test/storefront-fixtures";
import { findTablesGrownSince, takeTableCensus } from "../../test/table-census";

import { createBillingWebhookApi } from "./webhook";

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const createPaid = async (): Promise<{ stand: PurchaseStand; paid: InvoicedPurchase }> => {
  const stand = await createPurchaseStand(ids);
  const paid = await createInvoicedPurchase(stand);

  payInvoice(paid.invoice, PAID_AT);
  stand.clock.set(new Date(PAID_AT.getTime() + MS_PER_MINUTE));

  return { stand, paid };
};

const expectRefusedWithoutARow = async (
  receive: () => Promise<void>,
  refusal: { code: string; statusCode: number; details?: undefined },
): Promise<void> => {
  const before = await takeTableCensus();

  expect(await outcomeOf(receive())).toMatchObject({ kind: "refused", ...refusal });
  expect(await findTablesGrownSince(before)).toEqual([]);
};

describe("a genuine message of a paid invoice", () => {
  it("opens the access, enrolls the buyer and is finished", async () => {
    const { stand, paid } = await createPaid();
    const { buyer, onSale } = stand;

    await stand.webhook.receive(stand.payment.tell(paid.invoice));

    expect(await readSubscriptionTo(buyer.id, onSale)).toMatchObject({
      status: "ACTIVE",
      currentPeriodStart: PAID_AT,
      currentPeriodEnd: PAID_PERIOD_END,
    });
    expect(await listLiveEnrollments(buyer.id)).toMatchObject([{ planId: onSale.plans[0]?.id }]);
    expect(await readPurchase(paid.purchase.id)).toMatchObject({
      stage: "PAID",
      deliveredAt: expect.any(Date),
    });
    expect(await listEventsOf(ids, paid.invoice)).toMatchObject([
      { purchaseId: paid.purchase.id, processedAt: expect.any(Date), error: null },
    ]);
  });

  it("is applied to a purchase whose creation was never confirmed", async () => {
    const stand = await createPurchaseStand(ids);
    const paid = await createInvoicedPurchase(stand, { stage: "UNCONFIRMED" });

    payInvoice(paid.invoice, PAID_AT);
    stand.clock.set(PAID_AT);
    await stand.webhook.receive(stand.payment.tell(paid.invoice));

    expect(await readPurchase(paid.purchase.id)).toMatchObject({
      stage: "PAID",
      providerRef: paid.invoice.providerRef,
    });
    expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
  });

  it("is answered without a call to Monobank once it was worked", async () => {
    const { stand, paid } = await createPaid();
    const message = stand.payment.tell(paid.invoice);

    await stand.webhook.receive(message);

    const callsBefore = stand.payment.calls.length;

    await stand.webhook.receive(message);

    expect(callsBefore).toBeGreaterThan(0);
    expect(stand.payment.calls).toHaveLength(callsBefore);
  });
});

const IDLE_STATUSES: PurchaseStatus[] = [
  "AWAITING_PAYMENT",
  "PROCESSING",
  "HELD",
  "FAILED",
  "EXPIRED",
];

describe("a genuine message that moves no money", () => {
  it.each(IDLE_STATUSES)("is finished without a call to Monobank: %s", async (status) => {
    const stand = await createPurchaseStand(ids);
    const { invoice } = await createInvoicedPurchase(stand);

    await stand.webhook.receive(stand.payment.tell(invoice, { told: { status } }));

    expect(await listEventsOf(ids, invoice)).toMatchObject([
      { processedAt: expect.any(Date), error: null },
    ]);
    expect(stand.payment.calls).toEqual([]);
    expect(await listTransactions(stand.buyer.id)).toEqual([]);
  });

  it.each([
    ["closes an open purchase", "OPEN", "CLOSED"],
    ["leaves a paid purchase", "PAID", "PAID"],
  ] as const)("%s when it tells of an expired invoice", async (_name, before, after) => {
    const stand = await createPurchaseStand(ids);
    const { purchase, invoice } = await createInvoicedPurchase(stand, { stage: before });

    await stand.webhook.receive(stand.payment.tell(invoice, { told: { status: "EXPIRED" } }));

    expect(await readPurchase(purchase.id)).toMatchObject({ stage: after });
  });
});

describe("a genuine message of a declined invoice", () => {
  it.each([
    ["leaves the purchase open a millisecond before the end of its life", -1, "OPEN"],
    ["closes the purchase at the end of its life", 0, "CLOSED"],
  ] as const)("%s", async (_name, delayMs, stage) => {
    const stand = await createPurchaseStand(ids);
    const { purchase, invoice } = await createInvoicedPurchase(stand);

    invoice.status = "FAILED";
    stand.clock.set(new Date(endOfLifeOf(purchase).getTime() + delayMs));
    await stand.webhook.receive(stand.payment.tell(invoice));

    expect(await readPurchase(purchase.id)).toMatchObject({ stage });
  });
});

const UNHELD_REFERENCES: [name: string, reference: string | null][] = [
  ["an unknown reference", "clz00000000000000000pur9"],
  ["no reference", null],
];

const idleWithoutPurchase = IDLE_STATUSES.flatMap((status) =>
  UNHELD_REFERENCES.map(([name, reference]) => ({ status, name, reference })),
);

describe("a genuine message of a purchase we do not hold", () => {
  it.each(idleWithoutPurchase)(
    "is finished without an error when it moves no money: $status with $name",
    async ({ status, reference }) => {
      const stand = await createPurchaseStand(ids);
      const { invoice } = await createInvoicedPurchase(stand);

      await stand.webhook.receive(stand.payment.tell(invoice, { told: { status, reference } }));

      expect(await listEventsOf(ids, invoice)).toMatchObject([
        { purchaseId: null, processedAt: expect.any(Date), error: null },
      ]);
    },
  );

  it.each(UNHELD_REFERENCES)(
    "is finished with a warning when it has %s",
    async (_name, reference) => {
      const { stand, paid } = await createPaid();
      const { reports, linesOf } = observeBilling();

      paid.invoice.facts = { ...paid.invoice.facts, reference };
      await stand.webhook.receive(stand.payment.tell(paid.invoice));

      expect(await listEventsOf(ids, paid.invoice)).toMatchObject([
        { purchaseId: null, processedAt: expect.any(Date), error: "UNKNOWN_PURCHASE" },
      ]);
      expect(linesOf("billing.webhook.unknown_purchase")).toMatchObject([{ level: "warn" }]);
      expect(reports).toEqual([]);
      expect(await listTransactions(stand.buyer.id)).toEqual([]);
    },
  );
});

const FORGERIES: [name: string, forge: (genuine: SignedWebhook) => SignedWebhook][] = [
  ["an empty signature", ({ rawBody }) => ({ rawBody, signature: "" })],
  ["a wrong signature", ({ rawBody }) => ({ rawBody, signature: "test-signature-forged" })],
  [
    "another body under a genuine signature",
    ({ rawBody, signature }) => ({ rawBody: `${rawBody} `, signature }),
  ],
];

const KEY_FAILURES: [name: string, error: AppError][] = [
  ["a 502", new BadGatewayError("monobank failed the request")],
  ["a timeout", new TimeoutError("monobank did not answer in time")],
];

describe("a message that is refused", () => {
  it.each(FORGERIES)("as unauthorized with %s, and leaves no row", async (_name, forge) => {
    const { stand, paid } = await createPaid();
    const forged = forge(stand.payment.tell(paid.invoice));

    await expectRefusedWithoutARow(() => stand.webhook.receive(forged), {
      code: "UNAUTHORIZED",
      statusCode: 401,
      details: undefined,
    });
  });

  it.each(KEY_FAILURES)(
    "with the error of the key when that ends in %s, and leaves no row",
    async (_name, error) => {
      const { stand, paid } = await createPaid();
      const port: PaymentPort = {
        ...stand.payment.port,
        verifyWebhook: async () => {
          throw error;
        },
      };
      const webhook = createBillingWebhookApi({ getPayment: () => port, now: stand.clock.now });

      const { code, statusCode } = error;

      await expectRefusedWithoutARow(() => webhook.receive(stand.payment.tell(paid.invoice)), {
        code,
        statusCode,
      });
    },
  );

  it("as unreadable when it is genuine and no invoice, and leaves no row", async () => {
    const stand = await createPurchaseStand(ids);

    await expectRefusedWithoutARow(
      () => stand.webhook.receive(stand.payment.sign('{"cardToken":"synthetic-card-token-01"}')),
      { code: "BAD_GATEWAY", statusCode: 502 },
    );
  });

  it("as unavailable where payments are not configured, and leaves no row", async () => {
    const { stand, paid } = await createPaid();
    const webhook = createBillingWebhookApi({
      getPayment: () => {
        throw new PaymentsUnavailableError();
      },
      now: stand.clock.now,
    });

    await expectRefusedWithoutARow(() => webhook.receive(stand.payment.tell(paid.invoice)), {
      code: "PAYMENTS_UNAVAILABLE",
      statusCode: 503,
    });
  });
});
