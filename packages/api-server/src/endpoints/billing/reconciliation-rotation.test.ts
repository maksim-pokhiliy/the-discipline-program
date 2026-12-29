import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  createUnansweredCharge,
  errorEventsOf,
  failReads,
  REJECTION,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { createInvoicedPurchase, type InvoicedPurchase } from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  MS_PER_SECOND,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { after, createInvoicedRenewal } from "../../test/renewal-fixtures";
import { readPurchase } from "../../test/storefront-fixtures";

const QUESTIONS_A_RUN = 100;
const HOURS_IN_THE_FIRST_DAY = 23;
const MINUTE_SHORT_OF_23_HOURS = 23 * MS_PER_HOUR - MS_PER_MINUTE;
const LONGER_THAN_A_CROWD_MS = 120_000;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const countReads = ({ payment }: PurchaseStand): number => payment.countCalls("fetchPurchase");

const createPages = async (stand: PurchaseStand, count: number): Promise<InvoicedPurchase[]> => {
  const pages: InvoicedPurchase[] = [];
  const firstAt = after(PURCHASE_NOW, -2 * MS_PER_HOUR);

  for (let place = 0; place < count; place++) {
    pages.push(
      await createInvoicedPurchase(stand, {
        createdAt: after(firstAt, place * MS_PER_SECOND),
        expiresAt: after(firstAt, place * MS_PER_SECOND + MS_PER_HOUR),
      }),
    );
  }

  return pages;
};

describe("a question that gets no end", () => {
  it("is asked in every run of its first day and then once in 23 hours", async () => {
    const { stand, purchase } = await createUnansweredCharge(ids, { ageMs: 0 });

    await runHourly(stand, HOURS_IN_THE_FIRST_DAY);
    expect(countReads(stand)).toBe(HOURS_IN_THE_FIRST_DAY);

    await runHourly(stand, 1);
    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "UNCONFIRMED" });

    const readsOfTheFirstDay = countReads(stand);

    stand.clock.advance(MINUTE_SHORT_OF_23_HOURS);
    await runOf(stand);
    expect(countReads(stand)).toBe(readsOfTheFirstDay);

    stand.clock.advance(2 * MS_PER_MINUTE);
    await runOf(stand);
    expect(countReads(stand)).toBe(readsOfTheFirstDay + 1);
  });

  it.each([
    ["is still asked at the age of 29 days", 29, 1],
    ["is not asked any more at the age of 31 days", 31, 0],
  ])("%s once it is a person's", async (_name, days, reads) => {
    const stand = await createPurchaseStand(ids);

    await createInvoicedRenewal(stand, { stage: "UNCONFIRMED", ageMs: days * MS_PER_DAY });
    await runOf(stand);

    expect(countReads(stand)).toBe(reads);
  });
});

describe("the list of questions", () => {
  it(
    "holds a hundred a run, and those that always fail do not hide the last one",
    async () => {
      const stand = await createPurchaseStand(ids);
      const pages = await createPages(stand, QUESTIONS_A_RUN + 1);
      const last = pages.at(-1);
      const rejection = await REJECTION[1]();

      if (last === undefined) {
        throw new Error("no page was opened");
      }

      payInvoice(last.invoice, last.purchase.createdAt);
      stand.payment.hooks.beforeFetch = async (invoice) => {
        if (invoice !== last.invoice) {
          throw rejection;
        }
      };

      expect((await runOf(stand)).questions).toMatchObject({ stoppedBy: "LIMIT" });
      expect(countReads(stand)).toBe(QUESTIONS_A_RUN);

      await runHourly(stand, 1);
      expect(await readPurchase(last.purchase.id)).toMatchObject({ stage: "PAID" });
    },
    LONGER_THAN_A_CROWD_MS,
  );

  it("goes on after a question that fails for one record", async () => {
    const stand = await createPurchaseStand(ids);
    const [failing, paid] = await createPages(stand, 2);
    const rejection = await REJECTION[1]();

    if (failing === undefined || paid === undefined) {
      throw new Error("two pages were not opened");
    }

    payInvoice(paid.invoice, paid.purchase.createdAt);
    stand.payment.hooks.beforeFetch = async (invoice) => {
      if (invoice === failing.invoice) {
        throw rejection;
      }
    };

    expect((await runOf(stand)).questions).toMatchObject({ stoppedBy: null });
    expect(await readPurchase(failing.purchase.id)).toMatchObject({ stage: "OPEN" });
    expect(await readPurchase(paid.purchase.id)).toMatchObject({ stage: "PAID" });
  });

  it("ends at an outage and asks again in the next run", async () => {
    const stand = await createPurchaseStand(ids);
    const pages = await createPages(stand, 2);

    pages.forEach(({ invoice, purchase }) => payInvoice(invoice, purchase.createdAt));
    failReads(stand, new TimeoutError());

    expect((await runOf(stand)).questions).toMatchObject({ stoppedBy: "OUTAGE" });
    expect(countReads(stand)).toBe(1);

    stand.payment.hooks.beforeFetch = undefined;
    await runHourly(stand, 1);

    for (const { purchase } of pages) {
      expect(await readPurchase(purchase.id)).toMatchObject({ stage: "PAID" });
    }
  });
});

describe("a read that fails for one record", () => {
  it("is a warning in the first day of the record", async () => {
    const stand = await createPurchaseStand(ids);

    await createPages(stand, 1);
    failReads(stand, await REJECTION[1]());
    await runHourly(stand, 3);

    expect(countReads(stand)).toBe(3);
    expect(observers.lines.filter(({ level }) => level === "warn")).not.toEqual([]);
    expect(errorEventsOf(observers)).toEqual([]);
  });

  it("is an error at most once a day after it", async () => {
    const stand = await createPurchaseStand(ids);

    await createInvoicedRenewal(stand, { stage: "UNCONFIRMED", ageMs: 2 * MS_PER_DAY });
    failReads(stand, await REJECTION[1]());

    await runHourly(stand, 1);
    expect(errorEventsOf(observers)).toHaveLength(1);

    await runHourly(stand, 22);
    expect(errorEventsOf(observers)).toHaveLength(1);

    await runHourly(stand, 26);
    expect(errorEventsOf(observers).length).toBeGreaterThan(1);
  });
});
