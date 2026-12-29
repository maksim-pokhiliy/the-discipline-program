import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { payCharges, readRow, runHourly, runOf } from "../../test/billing-run-fixtures";
import { outcomeOf } from "../../test/concurrency";
import { createFakeEmail } from "../../test/fake-email";
import { payInvoice } from "../../test/fake-payment";
import { holdAthleteLock, untilAllWait } from "../../test/lock-waiters";
import { listOwedEmails, listOwedKinds } from "../../test/owed-email-reads";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  listEventsOf,
  listTransactions,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_HOUR, type PurchaseStand } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import {
  createInvoicedRenewal,
  createRenewingSubscription,
  createSubscriber,
} from "../../test/renewal-fixtures";
import { settleByMessage, settleByRead, type SettlementDoor } from "../../test/settlement-doors";
import { readPurchase } from "../../test/storefront-fixtures";
import { loseMessage } from "../../test/unfinished-messages";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

type Paid = { stand: PurchaseStand; paid: InvoicedPurchase };

const createPaidPage = async (): Promise<Paid> => {
  const stand = await createPurchaseStand(ids);
  const paid = await createInvoicedPurchase(stand);

  payInvoice(paid.invoice, stand.clock.now());

  return { stand, paid };
};

const createPaidCharge = async (): Promise<Paid> => {
  const stand = await createPurchaseStand(ids);

  await createRenewingSubscription(stand);

  const paid = await createInvoicedRenewal(stand);

  payInvoice(paid.invoice, stand.clock.now());

  return { stand, paid };
};

const PAID_FORMS = [
  { what: "a purchase", create: createPaidPage, prefix: "active" },
  { what: "a renewal", create: createPaidCharge, prefix: "renewed" },
];

const DOORS_AT_ONCE: { doors: string; settles: SettlementDoor[] }[] = [
  { doors: "a message and a question", settles: [settleByMessage, settleByRead] },
  { doors: "two messages", settles: [settleByMessage, settleByMessage] },
];

const CASES_AT_ONCE = PAID_FORMS.flatMap((form) =>
  DOORS_AT_ONCE.map((doors) => ({ ...form, ...doors })),
);

const keysOwedTo = async ({ buyer }: PurchaseStand): Promise<string[]> =>
  (await listOwedEmails(buyer.id)).map(({ eventKey }) => eventKey);

describe("one payment that two doors meet", () => {
  it.each(CASES_AT_ONCE)(
    "at once is told of once: $what, $doors",
    async ({ create, prefix, settles }) => {
      const { stand, paid } = await create();
      const held = await holdAthleteLock(stand.buyer.id);
      const settling = settles.map((settle) => settle(stand, paid));

      try {
        await untilAllWait(settling, "pg_advisory_xact_lock");
      } finally {
        await held.commit();
        await Promise.allSettled(settling);
      }

      await Promise.all(settling);

      expect(await keysOwedTo(stand)).toEqual([`${prefix}:${paid.purchase.id}`]);
    },
  );

  it.each(PAID_FORMS)("one after the other is told of once: $what", async ({ create, prefix }) => {
    const { stand, paid } = await create();

    await settleByMessage(stand, paid);
    stand.clock.advance(MS_PER_HOUR);
    await settleByMessage(stand, paid);
    await runOf(stand);

    expect(await keysOwedTo(stand)).toEqual([`${prefix}:${paid.purchase.id}`]);
  });

  it("a start that finds it and then its message, is told of once", async () => {
    const { stand, paid } = await createPaidPage();
    const { api, buyer, onSale } = stand;

    await loseMessage(stand, paid.invoice);

    expect(
      await outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false })),
    ).toMatchObject({ kind: "refused", code: "PAYMENT_PROCESSING" });

    await settleByMessage(stand, paid);

    expect(await keysOwedTo(stand)).toEqual([`active:${paid.purchase.id}`]);
  });
});

describe("two runs at once over one paid renewal", () => {
  it("owe one email and give one to the sender", async () => {
    const { stand } = await createSubscriber(ids);
    const mail = createFakeEmail();

    payCharges(stand);
    await Promise.all([runOf(stand, mail), runOf(stand, mail)]);

    expect(await listOwedKinds(stand.buyer.id)).toEqual(["RENEWED"]);
    expect(mail.sent.map(({ idempotencyKey }) => idempotencyKey)).toEqual(await keysOwedTo(stand));
  });
});

const LATER_WRITES = [
  { write: "the payment", table: "app_transactions", owedAfterTheCut: 0 },
  { write: "the purchase", table: "app_purchases", owedAfterTheCut: 0 },
  { write: "the program", table: "lms_plan_enrollments", owedAfterTheCut: 1 },
] as const;

const COLUMN_OF_ATHLETE = {
  app_transactions: "userId",
  app_purchases: "userId",
  lms_plan_enrollments: "athleteId",
} as const;

describe("a payment that is cut off before it is all written", () => {
  it.each(LATER_WRITES)("is told of once in the end: at $write", async ({ table, ...row }) => {
    const { stand, paid } = await createPaidPage();
    const refusal = await refuseWrites({
      table,
      column: COLUMN_OF_ATHLETE[table],
      value: stand.buyer.id,
    });
    let owedAfterTheCut: string[];

    try {
      await expect(settleByMessage(stand, paid)).rejects.toThrow();
      expect(await refusal.countRefused()).toBeGreaterThan(0);
      owedAfterTheCut = await keysOwedTo(stand);
    } finally {
      await refusal.allow();
    }

    await runHourly(stand, 1);

    expect(await keysOwedTo(stand)).toEqual([`active:${paid.purchase.id}`]);
    expect(owedAfterTheCut).toHaveLength(row.owedAfterTheCut);
    expect(await readPurchase(paid.purchase.id)).toMatchObject({
      stage: "PAID",
      deliveredAt: stand.clock.now(),
    });
  });
});

describe("a payment whose email the database refuses", () => {
  it.each(PAID_FORMS)(
    "is not written either, and the next run applies it once: $what",
    async ({ create, prefix }) => {
      const { stand, paid } = await create();
      const { buyer, clock } = stand;
      const paymentsBefore = await listTransactions(buyer.id);
      const refusal = await refuseWrites({
        table: "app_billing_emails",
        column: "eventKey",
        value: `${prefix}:${paid.purchase.id}`,
      });

      try {
        await expect(settleByMessage(stand, paid)).rejects.toThrow();
        expect(await refusal.countRefused()).toBeGreaterThan(0);
      } finally {
        await refusal.allow();
      }

      expect(await listTransactions(buyer.id)).toEqual(paymentsBefore);
      expect(await listEventsOf(ids, paid.invoice)).toMatchObject([{ processedAt: null }]);

      await runHourly(stand, 1);

      expect(await listTransactions(buyer.id)).toHaveLength(paymentsBefore.length + 1);
      expect(await keysOwedTo(stand)).toEqual([`${prefix}:${paid.purchase.id}`]);
      expect((await readRow(stand)).currentPeriodEnd > clock.now()).toBe(true);
    },
  );
});
