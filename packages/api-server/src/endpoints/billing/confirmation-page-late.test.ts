import { type ChargeStarter } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  DECLINED_BY_BANK,
  errorEventsOf,
  failReads,
  listRenewalPayments,
  payCharges,
  readRow,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { failInvoice, type LedgerInvoice, payInvoice } from "../../test/fake-payment";
import {
  createInGrace,
  GRACE_OPENED_AT,
  PAID_ONWARDS_TO,
  periodOf,
  REPEAT_AT,
} from "../../test/own-charge-fixtures";
import { type InvoicedPurchase } from "../../test/payment-fixtures";
import { MS_PER_DAY, MS_PER_HOUR, type PurchaseStand } from "../../test/purchase-stand";
import { createInvoicedRenewal, createSubscriber } from "../../test/renewal-fixtures";
import { readPurchase } from "../../test/storefront-fixtures";

const PERIOD_AFTER_NEXT_END = new Date("2027-05-05T09:00:00.000Z");
const HOURS_OF_FOUR_DAYS = 96;
const MAX_QUESTIONS_A_PAGE = 26;
const LATE_PAGE_LIFE_HOURS = 72;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createLatePage = (
  stand: PurchaseStand,
  startedBy: ChargeStarter | null = "ATHLETE",
  ageMs = 2 * MS_PER_HOUR,
): Promise<InvoicedPurchase> =>
  createInvoicedRenewal(stand, {
    stage: "CLOSED",
    failureCode: "CHALLENGE",
    ageMs,
    purchase: { startedBy },
  });

const createEndedWithLatePage = async (ageMs = 2 * MS_PER_HOUR) => {
  const { stand } = await createSubscriber(ids, { form: "expired" });

  return { stand, ...(await createLatePage(stand, "ATHLETE", ageMs)) };
};

const countReadsOf = ({ payment }: PurchaseStand, { providerRef }: LedgerInvoice): number =>
  payment.calls.filter(
    ({ method, subject }) => method === "fetchPurchase" && subject === providerRef,
  ).length;

const STARTERS: [name: string, startedBy: ChargeStarter | null][] = [
  ["the athlete's", "ATHLETE"],
  ["the run's", "RUN"],
  ["one of before the mark", null],
];

describe("a closed confirmation page that was paid without a message", () => {
  it.each(STARTERS)(
    "pays the owed period in the next run, which makes no automatic repeat: %s",
    async (_name, startedBy) => {
      const { stand } = await createInGrace(ids);

      stand.clock.set(REPEAT_AT);

      const { purchase, invoice } = await createLatePage(stand, startedBy);

      payCharges(stand);
      payInvoice(invoice, stand.clock.now());
      await runOf(stand);

      expect(await readPurchase(purchase.id)).toMatchObject({ stage: "PAID" });
      expect(countCharges(stand)).toBe(0);
      expect((await listRenewalPayments(stand)).map(periodOf)).toEqual([
        { periodStart: GRACE_OPENED_AT, periodEnd: PAID_ONWARDS_TO },
      ]);
      expect(await readRow(stand)).toMatchObject({
        status: "ACTIVE",
        currentPeriodEnd: PAID_ONWARDS_TO,
        nextChargeAt: null,
      });
    },
  );

  it("pays the next period when the automatic repeat has paid the owed one", async () => {
    const { stand } = await createInGrace(ids);

    stand.clock.set(REPEAT_AT);

    const { invoice } = await createLatePage(stand);

    payCharges(stand);
    await runOf(stand);
    expect(countCharges(stand)).toBe(1);

    payInvoice(invoice, stand.clock.now());
    await runHourly(stand, 1);

    expect((await listRenewalPayments(stand)).map(periodOf)).toEqual([
      { periodStart: GRACE_OPENED_AT, periodEnd: PAID_ONWARDS_TO },
      { periodStart: PAID_ONWARDS_TO, periodEnd: PERIOD_AFTER_NEXT_END },
    ]);
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      currentPeriodEnd: PERIOD_AFTER_NEXT_END,
    });
    expect(countCharges(stand)).toBe(1);
  });

  it("is found within 23 hours on the days after the first", async () => {
    const { stand, purchase, invoice } = await createEndedWithLatePage();

    await runHourly(stand, 28);
    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "CLOSED" });

    payInvoice(invoice, stand.clock.now());
    await runHourly(stand, 23);

    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "PAID" });
    expect(await listRenewalPayments(stand)).toHaveLength(1);
  });
});

describe("the questions about a closed confirmation page", () => {
  it("come every hour of the first day, then once in 23 hours, and end after three days", async () => {
    const { stand, invoice } = await createEndedWithLatePage(MS_PER_HOUR);
    const askedAtHours: number[] = [];

    for (let ageHours = 2; ageHours <= HOURS_OF_FOUR_DAYS; ageHours++) {
      const before = countReadsOf(stand, invoice);

      await runHourly(stand, 1);

      if (countReadsOf(stand, invoice) > before) {
        askedAtHours.push(ageHours);
      }
    }

    const askedWithin = (from: number, to: number): number[] =>
      askedAtHours.filter((hour) => hour >= from && hour < to);

    expect(askedWithin(0, 24)).toEqual(Array.from({ length: 22 }, (_, place) => place + 2));
    expect(askedWithin(24, 48)).toHaveLength(1);
    expect(askedWithin(48, LATE_PAGE_LIFE_HOURS)).toHaveLength(1);
    expect(askedAtHours.filter((hour) => hour > LATE_PAGE_LIFE_HOURS)).toEqual([]);
    expect(countReadsOf(stand, invoice)).toBeLessThanOrEqual(MAX_QUESTIONS_A_PAGE);
    expect(errorEventsOf(observers)).toEqual([]);
  });

  it.each<[string, (invoice: LedgerInvoice, now: Date) => void]>([
    ["failed", (invoice, now) => failInvoice(invoice, now, DECLINED_BY_BANK)],
    [
      "expired",
      (invoice) => {
        invoice.status = "EXPIRED";
      },
    ],
  ])(
    "end with a reading of %s, and a message that comes later is still applied",
    async (_name, end) => {
      const { stand, purchase, invoice } = await createEndedWithLatePage();

      end(invoice, stand.clock.now());
      await runHourly(stand, 4);

      expect(countReadsOf(stand, invoice)).toBe(1);
      expect(errorEventsOf(observers)).toEqual([]);

      stand.clock.advance(4 * MS_PER_DAY);
      payInvoice(invoice, stand.clock.now());
      await stand.webhook.receive(stand.payment.tell(invoice));

      expect(await readPurchase(purchase.id)).toMatchObject({ stage: "PAID" });
      expect(await listRenewalPayments(stand)).toHaveLength(1);
    },
  );

  it("stop at an outage, hold the charges of that run and come again in the next", async () => {
    const { stand } = await createInGrace(ids);

    stand.clock.set(REPEAT_AT);

    const { purchase, invoice } = await createLatePage(stand);

    payCharges(stand);
    payInvoice(invoice, stand.clock.now());
    failReads(stand, new TimeoutError("monobank did not answer in time"));

    expect(await runOf(stand)).toMatchObject({ questions: { stoppedBy: "OUTAGE" } });
    expect(countCharges(stand)).toBe(0);

    stand.payment.hooks.beforeFetch = undefined;
    await runHourly(stand, 1);

    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "PAID" });
    expect(countCharges(stand)).toBe(0);
  });
});
