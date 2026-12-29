import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { logger } from "@repo/shared";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  createNeighbour,
  payCharges,
  readRow,
  runOf,
} from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { createInvoicedPurchase, type InvoicedPurchase } from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_HOUR,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

const QUESTIONS_END_MS = 100_000;
const CHARGES_END_MS = 150_000;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createEndedPage = (stand: PurchaseStand): Promise<InvoicedPurchase> =>
  createInvoicedPurchase(stand, {
    createdAt: after(PURCHASE_NOW, -2 * MS_PER_HOUR),
    expiresAt: after(PURCHASE_NOW, -MS_PER_HOUR),
  });

const countReadsOf = ({ payment }: PurchaseStand, pages: InvoicedPurchase[]): number =>
  payment.calls.filter(
    ({ method, subject }) =>
      method === "fetchPurchase" && pages.some(({ invoice }) => invoice.providerRef === subject),
  ).length;

const takeWhenARowEnds = ({ clock }: PurchaseStand, ms: number): void => {
  vi.spyOn(logger, "info").mockImplementation((message) => {
    if (message === "billing.subscription.ended") {
      clock.advance(ms);
    }
  });
};

type Budget = {
  ms: number;
  reads: number;
  charges: number;
  questionsStop: "TIME" | null;
  chargesStop: "TIME" | null;
};

const BUDGETS: Budget[] = [
  { ms: QUESTIONS_END_MS - 1, reads: 1, charges: 1, questionsStop: null, chargesStop: null },
  { ms: QUESTIONS_END_MS, reads: 0, charges: 1, questionsStop: "TIME", chargesStop: null },
  { ms: CHARGES_END_MS - 1, reads: 0, charges: 1, questionsStop: "TIME", chargesStop: null },
  { ms: CHARGES_END_MS, reads: 0, charges: 0, questionsStop: "TIME", chargesStop: "TIME" },
];

describe("the time that the ends of a run took", () => {
  it.each(BUDGETS)(
    "counts for the questions and the charges: $ms ms leave $reads and $charges",
    async ({ ms, reads, charges, questionsStop, chargesStop }) => {
      const stand = await createPurchaseStand(ids);
      const page = await createEndedPage(stand);
      const ended = await createNeighbour(ids, stand, {
        subscription: { autoRenew: false, cardToken: null },
      });

      await createNeighbour(ids, stand);
      payCharges(stand);
      takeWhenARowEnds(stand, ms);

      const report = await runOf(stand);

      expect(await readRow(ended)).toMatchObject({ status: "EXPIRED" });
      expect(stand.clock.now()).toEqual(after(PURCHASE_NOW, ms));
      expect(countReadsOf(stand, [page])).toBe(reads);
      expect(countCharges(stand)).toBe(charges);
      expect(report.questions.stoppedBy).toBe(questionsStop);
      expect(report.charges.stoppedBy).toBe(chargesStop);
    },
  );
});

describe("the last instant of a list", () => {
  it.each([
    { ms: QUESTIONS_END_MS - 1, reads: 2 },
    { ms: QUESTIONS_END_MS, reads: 1 },
  ])("lets $reads questions start when the first took $ms ms", async ({ ms, reads }) => {
    const stand = await createPurchaseStand(ids);
    const pages = [await createEndedPage(stand), await createEndedPage(stand)];

    stand.payment.hooks.beforeFetch = async () => stand.clock.advance(ms);
    await runOf(stand);

    expect(countReadsOf(stand, pages)).toBe(reads);
  });

  it.each([
    { ms: CHARGES_END_MS - 1, charges: 2 },
    { ms: CHARGES_END_MS, charges: 1 },
  ])("lets $charges charges start when the first took $ms ms", async ({ ms, charges }) => {
    const stand = await createPurchaseStand(ids);

    await createNeighbour(ids, stand);
    await createNeighbour(ids, stand);
    stand.payment.hooks.onCharge = async (invoice) => {
      stand.clock.advance(ms);
      payInvoice(invoice, stand.clock.now());
    };
    await runOf(stand);

    expect(countCharges(stand)).toBe(charges);
  });
});
