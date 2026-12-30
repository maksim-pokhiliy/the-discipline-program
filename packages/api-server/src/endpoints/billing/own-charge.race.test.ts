import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type RetryChargeResponse } from "@repo/contracts/billing/subscription";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  DECLINED_BY_BANK,
  listRenewalPayments,
  listRenewals,
  payCharges,
  readRow,
  runOf,
} from "../../test/billing-run-fixtures";
import { answersOf, createGate, type Outcome, outcomeOf } from "../../test/concurrency";
import {
  failInvoice,
  type LedgerInvoice,
  payablePagesHandedOut,
  payInvoice,
} from "../../test/fake-payment";
import { holdAthleteLock, untilAllWait } from "../../test/lock-waiters";
import {
  challengeCharges,
  createConfirmationPage,
  createInGrace,
  endPagesOnRemoval,
  GRACE_OPENED_AT,
  PAID_ONWARDS_TO,
  periodOf,
  PROCESSING_409,
  REPEAT_AT,
  retryOutcome,
} from "../../test/own-charge-fixtures";
import { type PurchaseStand } from "../../test/purchase-stand";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const holdBank = (
  stand: PurchaseStand,
  settle: (invoice: LedgerInvoice) => void = (invoice) => payInvoice(invoice, stand.clock.now()),
) => {
  const gate = createGate();

  stand.payment.hooks.onCharge = async (invoice) => {
    await gate.pass();
    settle(invoice);
  };

  return gate;
};

const atOnce = async <T>(stand: PurchaseStand, operations: (() => Promise<T>)[]): Promise<T[]> => {
  const held = await holdAthleteLock(stand.buyer.id);
  const running: Promise<T>[] = [];

  try {
    for (const operation of operations) {
      running.push(operation());
      await untilAllWait(running, "pg_advisory_xact_lock");
    }
  } finally {
    await held.commit();
    await Promise.allSettled(running);
  }

  return Promise.all(running);
};

const expectPaidOnce = async (stand: PurchaseStand): Promise<void> => {
  expect((await listRenewalPayments(stand)).map(periodOf)).toEqual([
    { periodStart: GRACE_OPENED_AT, periodEnd: PAID_ONWARDS_TO },
  ]);
  expect(await readRow(stand)).toMatchObject({
    status: "ACTIVE",
    currentPeriodEnd: PAID_ONWARDS_TO,
    nextChargeAt: null,
  });
};

describe("two attempts of two tabs", () => {
  it("are one charge: the second is told to wait while the first is at the bank", async () => {
    const { stand } = await createInGrace(ids);
    const gate = holdBank(stand);
    const first = retryOutcome(stand);

    await Promise.race([gate.reached, first]);

    try {
      expect(await retryOutcome(stand)).toMatchObject(PROCESSING_409);
      expect(countCharges(stand)).toBe(1);
    } finally {
      gate.open();
      await Promise.allSettled([first]);
    }

    expect(await first).toEqual({ kind: "answered", answer: { outcome: "PAID" } });
    await expectPaidOnce(stand);
  });

  it("are one charge when both wait for the athlete's lock", async () => {
    const { stand } = await createInGrace(ids);

    payCharges(stand);

    const outcomes = await atOnce(stand, [() => retryOutcome(stand), () => retryOutcome(stand)]);

    expect(answersOf(outcomes)).toEqual([{ outcome: "PAID" }]);
    expect(countCharges(stand)).toBe(1);
    await expectPaidOnce(stand);
  });

  it("open one page of the bank between them", async () => {
    const { stand } = await createInGrace(ids);

    challengeCharges(stand);

    const pages = answersOf(
      await atOnce(stand, [() => retryOutcome(stand), () => retryOutcome(stand)]),
    ).flatMap((answer) => (answer.outcome === "CONFIRM" ? [answer.pageUrl] : []));

    expect(new Set(pages).size).toBe(1);
    expect(countCharges(stand)).toBe(1);
  });

  it("make one new charge when both find the hour of a page over", async () => {
    const { stand } = await createInGrace(ids);

    await createConfirmationPage(stand);
    payCharges(stand);

    const outcomes = await atOnce(stand, [() => retryOutcome(stand), () => retryOutcome(stand)]);

    expect(answersOf(outcomes)).toEqual([{ outcome: "PAID" }]);
    expect(countCharges(stand)).toBe(1);
    expect((await listRenewals(stand)).map(({ stage }) => stage)).toEqual(["CLOSED", "PAID"]);
    await expectPaidOnce(stand);
  });
});

describe("an own attempt and the automatic repeat", () => {
  it("are one charge while the run's is at the bank", async () => {
    const { stand } = await createInGrace(ids);

    stand.clock.set(REPEAT_AT);

    const gate = holdBank(stand);
    const running = runOf(stand);

    await Promise.race([gate.reached, running]);

    try {
      expect(await retryOutcome(stand)).toMatchObject(PROCESSING_409);
    } finally {
      gate.open();
      await Promise.allSettled([running]);
    }

    expect((await running).charges).toMatchObject({ paid: 1 });
    expect(countCharges(stand)).toBe(1);
    await expectPaidOnce(stand);
  });

  it("are one charge while the athlete's is at the bank, and the repeat keeps its date", async () => {
    const { stand } = await createInGrace(ids);

    stand.clock.set(REPEAT_AT);

    const gate = holdBank(stand);
    const retrying = retryOutcome(stand);

    await Promise.race([gate.reached, retrying]);

    try {
      await runOf(stand);
      expect(countCharges(stand)).toBe(1);
      expect(await readRow(stand)).toMatchObject({ nextChargeAt: REPEAT_AT });
    } finally {
      gate.open();
      await Promise.allSettled([retrying]);
    }

    expect(await retrying).toEqual({ kind: "answered", answer: { outcome: "PAID" } });
    await runOf(stand);
    expect(countCharges(stand)).toBe(1);
    await expectPaidOnce(stand);
  });

  it("are two charges and one payment when the athlete's is declined first", async () => {
    const { stand } = await createInGrace(ids);

    stand.clock.set(REPEAT_AT);

    const gate = holdBank(stand, (invoice) =>
      failInvoice(invoice, stand.clock.now(), DECLINED_BY_BANK),
    );
    const retrying = retryOutcome(stand);

    await Promise.race([gate.reached, retrying]);

    try {
      await runOf(stand);
    } finally {
      gate.open();
      await Promise.allSettled([retrying]);
    }

    expect(await retrying).toEqual({ kind: "answered", answer: { outcome: "DECLINED" } });

    payCharges(stand);
    await runOf(stand);
    expect(countCharges(stand)).toBe(2);
    await expectPaidOnce(stand);
  });

  it.each([
    ["the attempt first", true],
    ["the run first", false],
  ])("are one charge when both wait for the athlete's lock: %s", async (_name, isRetryFirst) => {
    const { stand } = await createInGrace(ids);

    stand.clock.set(REPEAT_AT);
    payCharges(stand);

    const both = [() => retryOutcome(stand), () => runOf(stand)];

    await atOnce<unknown>(stand, isRetryFirst ? both : both.reverse());

    expect(countCharges(stand)).toBe(1);
    await expectPaidOnce(stand);
  });
});

describe("an own attempt and a start of a new card at once", () => {
  const CASES = [
    { first: "the attempt", bank: "pays", isRetryFirst: true, isPaid: true },
    { first: "the start", bank: "pays", isRetryFirst: false, isPaid: true },
    { first: "the attempt", bank: "asks", isRetryFirst: true, isPaid: false },
    { first: "the start", bank: "asks", isRetryFirst: false, isPaid: false },
  ];

  it.each(CASES)(
    "leave one payment or one page to pay on: $first first, the bank $bank",
    async ({ isRetryFirst, isPaid }) => {
      const { stand } = await createInGrace(ids);
      const { api, buyer, onSale, payment } = stand;
      const starts: Outcome<{ pageUrl: string | null }>[] = [];
      const retries: Outcome<RetryChargeResponse>[] = [];

      (isPaid ? payCharges : challengeCharges)(stand);
      endPagesOnRemoval(stand);

      const both = [
        async () => {
          retries.push(await retryOutcome(stand));
        },
        async () => {
          starts.push(
            await outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false })),
          );
        },
      ];

      await atOnce(stand, isRetryFirst ? both : both.reverse());

      const waitingAtTheBank = payment.invoices.filter(({ status }) => status === "PROCESSING");
      const payable = payablePagesHandedOut(payment, answersOf(starts));
      const payments = await listRenewalPayments(stand);

      expect(retries).toHaveLength(1);
      expect(payments.length + payable.length + waitingAtTheBank.length).toBe(1);
      expect(countCharges(stand)).toBeLessThanOrEqual(1);
    },
  );
});
