import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { Currency } from "@repo/contracts/common";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling, textOf } from "../../test/billing-observers";
import { outcomeOf, untilBlockedOrSettled } from "../../test/concurrency";
import { failInvoice, type InvoiceFacts, type LedgerInvoice } from "../../test/fake-payment";
import { holdAthleteLock } from "../../test/lock-waiters";
import { CARD_TOKEN, type InvoicedPurchase, storedCardOf } from "../../test/payment-fixtures";
import { MS_PER_HOUR, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import {
  after,
  createInvoicedRenewal,
  createSubscriber,
  GRACE_MS,
  PERIOD_END,
  REPEAT_MS,
} from "../../test/renewal-fixtures";
import { settleByMessage, settleByRead } from "../../test/settlement-doors";
import { readPurchase, readSubscription } from "../../test/storefront-fixtures";

const MASKED_PAN = "444403******1902";
const CHARGED_CENTS = 98_765;
const RECORDED_AT = after(PERIOD_END, MS_PER_MINUTE);

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const createCharged = async () => {
  const subscriber = await createSubscriber(ids);
  const charge = await createInvoicedRenewal(subscriber.stand, {
    purchase: { amountCents: CHARGED_CENTS },
  });

  subscriber.stand.clock.set(RECORDED_AT);

  return { ...subscriber, charge };
};

type Telling = (stand: PurchaseStand, charge: InvoicedPurchase) => Promise<unknown>;

const oneAfterTheOther =
  (first: Telling, second: Telling): Telling =>
  async (stand, charge) => {
    await first(stand, charge);
    stand.clock.advance(MS_PER_HOUR);
    await second(stand, charge);
  };

const atOnce: Telling = async (stand, charge) => {
  const held = await holdAthleteLock(stand.buyer.id);
  const settling: Promise<unknown>[] = [];

  try {
    for (const settle of [settleByMessage, settleByRead]) {
      const settled = settle(stand, charge);

      settling.push(settled);
      await untilBlockedOrSettled("pg_advisory_xact_lock", settled);
    }
  } finally {
    await held.commit();
    await Promise.allSettled(settling);
  }

  await Promise.all(settling);
};

const TELLINGS: [name: string, tell: Telling][] = [
  ["the message first", oneAfterTheOther(settleByMessage, settleByRead)],
  ["the read first", oneAfterTheOther(settleByRead, settleByMessage)],
  ["both at once", atOnce],
];

describe("one failure of a charge, told by a message and read by the run", () => {
  it.each(TELLINGS)("opens one grace, from the first of them: %s", async (_name, tell) => {
    const { stand, subscription, charge } = await createCharged();

    failInvoice(charge.invoice, RECORDED_AT, "59");
    await tell(stand, charge);

    expect(await readSubscription(subscription.id)).toMatchObject({
      status: "PAST_DUE",
      graceEndsAt: after(RECORDED_AT, GRACE_MS),
      nextChargeAt: after(RECORDED_AT, REPEAT_MS),
    });
    expect(await readPurchase(charge.purchase.id)).toMatchObject({ stage: "CLOSED" });
  });

  it.each(TELLINGS)("sends one error when it was not the card: %s", async (_name, tell) => {
    const { stand, subscription, charge } = await createCharged();
    const { reports, linesOf } = observeBilling();

    failInvoice(charge.invoice, RECORDED_AT, "1054");
    await tell(stand, charge);

    expect(linesOf("billing.renewal.not_by_card")).toHaveLength(1);
    expect(reports).toHaveLength(1);
    expect(await readSubscription(subscription.id)).toEqual(subscription);
  });
});

const OTHER_AMOUNT: InvoiceFacts = { amountCents: CHARGED_CENTS + 1 };
const OTHER_CURRENCY: InvoiceFacts = { currency: Currency.USD };

const STATUSES = ["FAILED", "SUCCEEDED"] as const;

const MISMATCHES = STATUSES.flatMap((status) => [
  { status, what: "amount", facts: OTHER_AMOUNT },
  { status, what: "currency", facts: OTHER_CURRENCY },
  { status, what: "reference", facts: { reference: "clz00000000000000000ref1" } },
]);

const TOLD_MISMATCHES = [
  { what: "amount", facts: OTHER_AMOUNT },
  { what: "currency", facts: OTHER_CURRENCY },
];

const spoil = (invoice: LedgerInvoice, status: (typeof STATUSES)[number], facts: InvoiceFacts) => {
  invoice.status = status;
  invoice.facts = { ...invoice.facts, ...facts };
};

describe("an invoice that does not match its charge", () => {
  it.each(MISMATCHES)(
    "leaves the row and sends one error when it is read: $status, another $what",
    async ({ status, facts }) => {
      const { stand, subscription, charge } = await createCharged();
      const { reports } = observeBilling();

      spoil(charge.invoice, status, facts);
      await settleByRead(stand, charge);

      expect(reports).toHaveLength(1);
      expect(await readSubscription(subscription.id)).toEqual(subscription);
    },
  );

  it.each(TOLD_MISMATCHES)(
    "leaves the row and sends one error when a message tells of its failure: another $what",
    async ({ facts }) => {
      const { stand, subscription, charge } = await createCharged();
      const { reports } = observeBilling();

      spoil(charge.invoice, "FAILED", facts);
      await settleByMessage(stand, charge);

      expect(reports).toHaveLength(1);
      expect(await readSubscription(subscription.id)).toEqual(subscription);
    },
  );

  it("leaves the row and sends one error when the record holds another invoice", async () => {
    const { stand, subscription, charge } = await createCharged();
    const foreign = stand.payment.addInvoice(charge.invoice.input, "FAILED");
    const { reports } = observeBilling();

    await settleByRead(stand, { ...charge, invoice: foreign });

    expect(reports).toHaveLength(1);
    expect(await readSubscription(subscription.id)).toEqual(subscription);
  });
});

const SPOKEN_CASES: [name: string, event: string, end: (invoice: LedgerInvoice) => void][] = [
  [
    "a refusal by the card",
    "billing.renewal.declined",
    (invoice) => failInvoice(invoice, RECORDED_AT, "59"),
  ],
  [
    "a refusal for another reason",
    "billing.renewal.not_by_card",
    (invoice) => failInvoice(invoice, RECORDED_AT, "1054"),
  ],
];

describe("what is said of a charge that was not paid", () => {
  it.each(SPOKEN_CASES)("is ids and codes only: %s", async (_name, event, end) => {
    const { stand, charge } = await createCharged();
    const { buyer, onSale } = stand;
    const { lines, reports, linesOf } = observeBilling();

    end(charge.invoice);
    charge.invoice.facts = {
      ...charge.invoice.facts,
      storedCard: { ...storedCardOf(buyer.id), maskedPan: MASKED_PAN },
      paidWith: { maskedPan: MASKED_PAN, paymentSystem: "visa" },
    };

    expect(await outcomeOf(settleByRead(stand, charge))).toMatchObject({ kind: "answered" });
    expect(textOf(linesOf(event))).toContain(charge.purchase.id);

    const said = textOf([lines, reports]);

    for (const secret of [
      CARD_TOKEN,
      MASKED_PAN,
      buyer.email,
      onSale.product.title,
      String(CHARGED_CENTS),
    ]) {
      expect(said).not.toContain(secret);
    }
  });
});
