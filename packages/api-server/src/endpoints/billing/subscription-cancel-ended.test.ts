import { type Purchase, type PurchaseStage } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { readRow } from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  listTransactions,
  storedCardOf,
} from "../../test/payment-fixtures";
import {
  MS_PER_DAY,
  MS_PER_MINUTE,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import {
  after,
  createInvoicedRenewal,
  createPaidRenewal,
  createRenewalRecord,
  createSecondCover,
  createSubscriber,
  type RowForm,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { SETTLEMENT_DOORS } from "../../test/settlement-doors";
import { readPurchase, readSubscription } from "../../test/storefront-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const PAID_AGO_MS = 2 * MS_PER_DAY;
const ENDED_AGO_MS = 3 * MS_PER_DAY;
const CANCELED_BEFORE = after(PURCHASE_NOW, -8 * MS_PER_DAY);

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const ENDED_ROWS: [name: string, form: RowForm][] = [
  ["a row past its grace", "in-grace"],
  ["a row that the run has ended", "expired"],
];

const createEnded = async (form: RowForm): Promise<Subscriber> => {
  const subscriber = await createSubscriber(ids, { form });
  const { stand, subscription } = subscriber;

  stand.clock.set(after(subscription.currentPeriodEnd, ENDED_AGO_MS));

  return subscriber;
};

const cancel = ({ stand, subscription }: Subscriber) =>
  createBillingSubscriptionApi({ now: stand.clock.now }).cancel(stand.buyer.id, subscription.id);

const createCharge = (stage: PurchaseStage) => (stand: PurchaseStand) =>
  createRenewalRecord(stand, { stage, ageMs: PAID_AGO_MS });

const createPage =
  (stage: PurchaseStage, autoRenew = true) =>
  async (stand: PurchaseStand): Promise<Purchase> => {
    const { purchase } = await createInvoicedPurchase(stand, { stage, autoRenew });

    return purchase;
  };

const createClosedCharge = async (stand: PurchaseStand): Promise<Purchase> => {
  const { purchase } = await createInvoicedRenewal(stand, {
    stage: "CLOSED",
    failureCode: "CHALLENGE",
    ageMs: PAID_AGO_MS,
  });

  return purchase;
};

const createClosedBeforeAPaidOne = async (stand: PurchaseStand): Promise<void> => {
  const { id, currentPeriodStart, currentPeriodEnd } = await readRow(stand);

  await createInvoicedRenewal(stand, {
    stage: "CLOSED",
    failureCode: "59",
    ageMs: stand.clock.now().getTime() - currentPeriodStart.getTime(),
  });
  await createPaidRenewal(stand, id, {
    paidAt: after(currentPeriodStart, MS_PER_DAY),
    periodStart: currentPeriodStart,
    periodEnd: currentPeriodEnd,
  });
};

const COMING: [name: string, create: (stand: PurchaseStand) => Promise<Purchase>][] = [
  ["a charge in CLAIMED", createCharge("CLAIMED")],
  ["a charge in UNCONFIRMED", createCharge("UNCONFIRMED")],
  ["a closed charge with an invoice id", createClosedCharge],
  ["a renewing purchase in CLAIMED", createPage("CLAIMED")],
  ["a renewing purchase in OPEN", createPage("OPEN")],
  ["a renewing purchase in UNCONFIRMED", createPage("UNCONFIRMED")],
];

const NOT_COMING: [name: string, create: (stand: PurchaseStand) => Promise<unknown>][] = [
  ["there is no other record", async () => null],
  ["its closed charge has no invoice", createCharge("CLOSED")],
  ["a renewal was paid after it closed", createClosedBeforeAPaidOne],
  ["only a one-off page is open", createPage("OPEN", false)],
  [
    "the page is of another product",
    async (stand) => createPage("OPEN")((await createSecondCover(ids, stand)).stand),
  ],
];

const casesOf = <T>(records: [name: string, create: T][]) =>
  ENDED_ROWS.flatMap(([row, form]) =>
    records.map(([record, create]) => ({ row, form, record, create })),
  );

describe("a cancel of a row that its dates have ended", () => {
  it.each(casesOf(COMING))(
    "is recorded while a renewing payment may still come: $row, $record",
    async ({ form, create }) => {
      const ended = await createEnded(form);

      await create(ended.stand);
      await cancel(ended);

      expect(await readSubscription(ended.subscription.id)).toMatchObject({
        canceledAt: ended.stand.clock.now(),
        cardToken: null,
      });
    },
  );

  it.each(casesOf(NOT_COMING))(
    "records no instant when no renewing payment may come: $row, $record",
    async ({ form, create }) => {
      const ended = await createEnded(form);

      await create(ended.stand);
      await cancel(ended);

      expect(await readSubscription(ended.subscription.id)).toMatchObject({ canceledAt: null });
    },
  );
});

const GIVEN_UP = [
  { stage: "UNCONFIRMED", failureCode: "NO_ANSWER" },
  { stage: "CLOSED", failureCode: "CHALLENGE" },
] as const;

describe("a second cancel after a charge that was closed", () => {
  const CASES = (["cancelled", "expired"] as const).flatMap((form) => [
    { form, held: "an", verdict: "moves", isMoved: true },
    { form, held: "no", verdict: "keeps", isMoved: false },
  ]);

  it.each(CASES)(
    "$verdict the instant when the charge has $held invoice id: $form row",
    async ({ form, isMoved }) => {
      const cancelled = await createSubscriber(ids, {
        form,
        ...(form === "expired" ? { subscription: { canceledAt: CANCELED_BEFORE } } : {}),
      });
      const { stand, subscription } = cancelled;

      await (isMoved ? createClosedCharge : createCharge("CLOSED"))(stand);
      await cancel(cancelled);

      expect(subscription.canceledAt).not.toEqual(stand.clock.now());
      expect((await readSubscription(subscription.id)).canceledAt).toEqual(
        isMoved ? stand.clock.now() : subscription.canceledAt,
      );
    },
  );
});

describe("a payment found after the cancel of an ended row", () => {
  const CASES = ENDED_ROWS.flatMap(([row, form]) =>
    SETTLEMENT_DOORS.flatMap(([door, settle]) =>
      GIVEN_UP.map((givenUp) => ({ row, form, door, settle, ...givenUp })),
    ),
  );

  const payBeforeTheCancel = (
    { stand, subscription }: Subscriber,
    { invoice }: InvoicedPurchase,
  ): void =>
    payInvoice(
      invoice,
      after(subscription.currentPeriodEnd, ENDED_AGO_MS - PAID_AGO_MS),
      storedCardOf(stand.buyer.id),
    );

  it.each(CASES)(
    "adds its period and leaves the row cancelled, without a card: $row, $stage, $door",
    async ({ form, settle, stage, failureCode }) => {
      const ended = await createEnded(form);
      const { stand, subscription } = ended;
      const charge = await createInvoicedRenewal(stand, {
        stage,
        failureCode,
        ageMs: PAID_AGO_MS,
      });

      payBeforeTheCancel(ended, charge);

      const canceledAt = stand.clock.now();

      await cancel(ended);
      stand.clock.advance(MS_PER_MINUTE);
      await settle(stand, charge);

      const renewals = (await listTransactions(stand.buyer.id)).filter(
        ({ kind }) => kind === "RENEWAL",
      );
      const row = await readSubscription(subscription.id);

      expect(row).toMatchObject({ status: "CANCELED", canceledAt, cardToken: null });
      expect(renewals).toHaveLength(1);
      expect(row.currentPeriodEnd).toEqual(renewals[0]?.periodEnd);
      expect(row.currentPeriodEnd.getTime()).toBeGreaterThan(stand.clock.now().getTime());
      expect(await readPurchase(charge.purchase.id)).toMatchObject({ stage: "PAID" });
    },
  );
});
