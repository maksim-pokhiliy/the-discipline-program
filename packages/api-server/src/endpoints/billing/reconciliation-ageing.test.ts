import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  CONFIGURATION_REFUSALS,
  countCharges,
  createUnansweredCharge,
  createUntakenCharge,
  errorEventsOf,
  failReads,
  failStatements,
  isOpenAt,
  listRenewals,
  OUTAGES,
  payCharges,
  readRow,
  REJECTION,
  runHourly,
  runOf,
  UNREADABLE_ANSWER,
  withoutPause,
} from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { MS_PER_HOUR, type PurchaseStand } from "../../test/purchase-stand";
import { CHARGE_LIFE_MS, GRACE_MS, PERIOD_END } from "../../test/renewal-fixtures";
import { readPurchase } from "../../test/storefront-fixtures";

const HOURS_OF_THREE_DAYS = 72;
const ALMOST_A_DAY = CHARGE_LIFE_MS - 1;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const listStrangers = (stand: PurchaseStand, reference: string | null): void => {
  stand.payment.hooks.onList = async () => [
    { providerRef: "test-invoice-of-another", reference: "another-reference" },
    { providerRef: "test-invoice-of-nobody", reference },
  ];
};

const expectNoChargeForThreeDays = async (stand: PurchaseStand): Promise<void> => {
  payCharges(stand);
  await runHourly(stand, HOURS_OF_THREE_DAYS);

  expect(countCharges(stand)).toBe(0);
  expect(isOpenAt(await readRow(stand), stand.clock.now())).toBe(true);
};

describe("a charge that the statement does not hold", () => {
  const COMPLETE: [string, (stand: PurchaseStand) => void][] = [
    ["an empty statement", () => undefined],
    ["a statement with the references of others", (stand) => listStrangers(stand, "third")],
  ];

  it.each(COMPLETE)("stays unanswered before its day is over: %s", async (_name, list) => {
    const { stand, purchase } = await createUntakenCharge(ids, { ageMs: ALMOST_A_DAY });

    list(stand);
    await runOf(stand);

    expect(stand.payment.countCalls("listPayments")).toBe(1);
    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "CLAIMED", failureCode: null });
    expect(errorEventsOf(observers)).toEqual([]);
  });

  it.each(COMPLETE)("is closed after a day and charged anew once: %s", async (_name, list) => {
    const { stand, purchase } = await createUntakenCharge(ids, { ageMs: CHARGE_LIFE_MS });

    list(stand);
    payCharges(stand);
    await runOf(stand);

    expect(await readPurchase(purchase.id)).toMatchObject({
      stage: "CLOSED",
      failureCode: "NOT_FOUND",
    });
    expect(errorEventsOf(observers)).toEqual(["billing.renewal.unanswered"]);

    await runHourly(stand, 2);

    expect(countCharges(stand)).toBe(1);
    expect(await listRenewals(stand)).toMatchObject([{ stage: "CLOSED" }, { stage: "PAID" }]);
    expect(errorEventsOf(observers)).toHaveLength(1);
  });
});

describe("a charge that the statement cannot answer for", () => {
  const INCOMPLETE: [string, (stand: PurchaseStand) => Promise<void>][] = [
    ["an item without a reference", async (stand) => listStrangers(stand, null)],
    ...[REJECTION, UNREADABLE_ANSWER].map(
      ([name, toError]): [string, (stand: PurchaseStand) => Promise<void>] => [
        name,
        async (stand) => failStatements(stand, await toError()),
      ],
    ),
  ];

  it.each(INCOMPLETE)("stays unanswered before its day is over: %s", async (_name, answer) => {
    const { stand, purchase } = await createUntakenCharge(ids, { ageMs: ALMOST_A_DAY });

    await answer(stand);
    await runOf(stand);

    expect(stand.payment.countCalls("listPayments")).toBe(1);
    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "CLAIMED" });
  });

  it.each(INCOMPLETE)(
    "becomes a person's after a day, without a charge: %s",
    async (_name, answer) => {
      const { stand, purchase } = await createUntakenCharge(ids, { ageMs: CHARGE_LIFE_MS });
      const before = await readRow(stand);

      await answer(stand);
      await runOf(stand);

      expect(await readPurchase(purchase.id)).toMatchObject({ stage: "UNCONFIRMED" });
      expect(observers.linesOf("billing.renewal.unanswered")).toHaveLength(1);
      expect(withoutPause(await readRow(stand))).toEqual(withoutPause(before));

      await expectNoChargeForThreeDays(stand);
      expect(observers.linesOf("billing.renewal.unanswered")).toHaveLength(1);
    },
  );
});

describe("a charge whose question meets an outage or a refusal of ours", () => {
  const AGES: [string, number][] = [
    ["an hour", MS_PER_HOUR],
    ["a day", CHARGE_LIFE_MS],
    ["two days", GRACE_MS],
  ];
  const ASKED = [
    ["the statement", createUntakenCharge],
    ["the status", createUnansweredCharge],
  ] as const;
  const CASES = [...OUTAGES, ...CONFIGURATION_REFUSALS].flatMap(([failure, toError]) =>
    AGES.flatMap(([age, ageMs]) =>
      ASKED.map(([asked, create]) => ({ asked, create, failure, toError, age, ageMs })),
    ),
  );

  it.each(CASES)(
    "does not change at the age of $age when $asked meets $failure",
    async ({ create, toError, ageMs }) => {
      const { stand, purchase } = await create(ids, { ageMs });
      const { stage, failureCode, providerRef } = purchase;
      const error = await toError();

      failStatements(stand, error);
      failReads(stand, error);
      await runOf(stand);

      expect(stand.payment.calls).toHaveLength(1);
      expect(await readPurchase(purchase.id)).toMatchObject({ stage, failureCode, providerRef });
    },
  );
});

describe("a charge whose invoice is still in progress", () => {
  const IN_PROGRESS = ["PROCESSING", "HELD", "AWAITING_PAYMENT"] as const;

  it.each(IN_PROGRESS)("stays unanswered before its day is over: %s", async (status) => {
    const { stand, purchase, invoice } = await createUnansweredCharge(ids, {
      ageMs: ALMOST_A_DAY,
    });

    invoice.status = status;
    await runOf(stand);

    expect(stand.payment.countCalls("fetchPurchase")).toBe(1);
    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "CLAIMED" });
    expect(errorEventsOf(observers)).toEqual([]);
  });

  it.each(IN_PROGRESS)("becomes a person's after a day, without a charge: %s", async (status) => {
    const { stand, purchase, invoice } = await createUnansweredCharge(ids, {
      ageMs: CHARGE_LIFE_MS,
    });

    invoice.status = status;
    await runOf(stand);
    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "UNCONFIRMED" });
    expect(observers.linesOf("billing.renewal.unanswered")).toHaveLength(1);

    await expectNoChargeForThreeDays(stand);
  });

  it("is applied when a message tells of the payment after that, also when the grace is over", async () => {
    const { stand, purchase, invoice } = await createUnansweredCharge(ids, {
      ageMs: CHARGE_LIFE_MS,
      form: "in-grace",
    });
    const owedFrom = (await readRow(stand)).currentPeriodEnd;

    await runHourly(stand, 2);
    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "UNCONFIRMED" });
    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED", cardToken: null });

    payInvoice(invoice, PERIOD_END);
    await stand.webhook.receive(stand.payment.tell(invoice));

    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "PAID" });
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      autoRenew: true,
      currentPeriodStart: owedFrom,
      endedAt: null,
    });
  });
});
