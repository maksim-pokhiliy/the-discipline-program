import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  failReads,
  listRenewalPayments,
  payCharges,
  readRow,
} from "../../test/billing-run-fixtures";
import { type Outcome, outcomeOf } from "../../test/concurrency";
import { type LedgerInvoice, payInvoice } from "../../test/fake-payment";
import {
  createInGrace,
  GRACE_OPENED_AT,
  invoiceOfLastCharge,
  isAthleteLockFree,
  openConfirmation,
  PAID_ONWARDS_TO,
  PROCESSING_409,
  retry,
  retryOutcome,
} from "../../test/own-charge-fixtures";
import {
  createInvoicedPurchase,
  type InvoicedPurchase,
  listTransactions,
} from "../../test/payment-fixtures";
import { MS_PER_HOUR, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { after, createInvoicedRenewal } from "../../test/renewal-fixtures";
import {
  createPlanOnSale,
  createProductOnSale,
  readPurchase,
} from "../../test/storefront-fixtures";
import { loseMessage } from "../../test/unfinished-messages";

const MAX_ROUNDS = 3;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

type OpenPage = (stand: PurchaseStand) => Promise<InvoicedPurchase>;

const openPageOfAnHour = (stand: PurchaseStand): Promise<InvoicedPurchase> =>
  createInvoicedPurchase(stand, {
    autoRenew: true,
    kind: "PAY_NOW",
    createdAt: after(stand.clock.now(), -10 * MS_PER_MINUTE),
    expiresAt: after(stand.clock.now(), 50 * MS_PER_MINUTE),
  });

const PAGES: [name: string, open: OpenPage][] = [
  ["of the same product", openPageOfAnHour],
  [
    "of a product that shares a program",
    async (stand) =>
      openPageOfAnHour({
        ...stand,
        onSale: await createProductOnSale(ids, {
          plans: [...stand.onSale.plans, await createPlanOnSale(ids)],
        }),
      }),
  ],
];

const createWithPage = async (open: OpenPage = openPageOfAnHour) => {
  const { stand } = await createInGrace(ids);
  const page = await open(stand);

  payCharges(stand);

  return { stand, page };
};

describe("an own attempt over an open page of a new card", () => {
  it.each(PAGES)("closes the page and then charges: %s", async (_name, open) => {
    const { stand, page } = await createWithPage(open);
    const seen: unknown[] = [];

    stand.payment.hooks.onRemove = async (invoice) => {
      seen.push(["remove", await isAthleteLockFree(stand)]);
      invoice.status = "EXPIRED";
    };
    stand.payment.hooks.beforeCharge = async () => {
      const { stage } = await readPurchase(page.purchase.id);

      seen.push(["charge", await isAthleteLockFree(stand), stage]);
    };

    expect(await retry(stand)).toEqual({ outcome: "PAID" });
    expect(seen).toEqual([
      ["remove", true],
      ["charge", true, "CLOSED"],
    ]);
    expect(await listRenewalPayments(stand)).toHaveLength(1);
  });

  it("charges nothing when that page was paid, and applies it once", async () => {
    const { stand, page } = await createWithPage();

    payInvoice(page.invoice, stand.clock.now());

    expect(await retryOutcome(stand)).toMatchObject(PROCESSING_409);
    expect(countCharges(stand)).toBe(0);
    expect(await readPurchase(page.purchase.id)).toMatchObject({ stage: "PAID" });
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      currentPeriodStart: GRACE_OPENED_AT,
      currentPeriodEnd: PAID_ONWARDS_TO,
    });
    expect(await listTransactions(stand.buyer.id)).toHaveLength(2);
  });

  it("charges nothing while that page is being paid", async () => {
    const { stand, page } = await createWithPage();

    page.invoice.status = "PROCESSING";

    expect(await retryOutcome(stand)).toMatchObject(PROCESSING_409);
    expect(countCharges(stand)).toBe(0);
  });

  it("charges nothing when the bank keeps that page payable", async () => {
    const { stand } = await createWithPage();

    stand.payment.hooks.onRemove = async () => undefined;

    expect(await retryOutcome(stand)).toMatchObject({ code: "BAD_GATEWAY", statusCode: 502 });
    expect(countCharges(stand)).toBe(0);
  });

  it("charges nothing when the bank does not answer about that page", async () => {
    const { stand, page } = await createWithPage();

    failReads(stand, new TimeoutError("monobank did not answer in time"));

    expect(await retryOutcome(stand)).toMatchObject({ code: "TIMEOUT", statusCode: 504 });
    expect(countCharges(stand)).toBe(0);
    expect(await readPurchase(page.purchase.id)).toMatchObject({ stage: "OPEN" });
  });

  it("gives up after three rounds that each found another page", async () => {
    const { stand } = await createWithPage();

    stand.payment.hooks.onRemove = async (invoice) => {
      invoice.status = "EXPIRED";
      await openPageOfAnHour(stand);
    };

    expect(await retryOutcome(stand)).toMatchObject({ code: "PURCHASE_IN_PROGRESS" });
    expect(stand.payment.countCalls("removePurchase")).toBe(MAX_ROUNDS);
    expect(countCharges(stand)).toBe(0);
  });
});

describe("a start of a new card while an own attempt is at the bank", () => {
  it("is told to wait, and the attempt is paid once", async () => {
    const { stand } = await createInGrace(ids);
    const { api, buyer, onSale, clock } = stand;
    const starts: Outcome<unknown>[] = [];

    stand.payment.hooks.onCharge = async (invoice) => {
      starts.push(
        await outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: true })),
      );
      payInvoice(invoice, clock.now());
    };

    expect(await retry(stand)).toEqual({ outcome: "PAID" });
    expect(starts).toMatchObject([PROCESSING_409]);
    expect(stand.payment.countCalls("createPurchase")).toBe(0);
    expect(await listRenewalPayments(stand)).toHaveLength(1);
  });
});

describe("an own attempt after a payment that was not applied yet", () => {
  const expectAppliedInstead = async (
    stand: PurchaseStand,
    invoice: LedgerInvoice,
    chargedBefore: number,
  ): Promise<void> => {
    expect(await retryOutcome(stand)).toMatchObject(PROCESSING_409);
    expect(countCharges(stand)).toBe(chargedBefore);
    expect(await listRenewalPayments(stand)).toMatchObject([{ providerTxId: invoice.providerRef }]);
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      currentPeriodEnd: PAID_ONWARDS_TO,
    });
  };

  it.each(["RUN", "ATHLETE"] as const)(
    "applies a closed page that was paid late and charges nothing: started by %s",
    async (startedBy) => {
      const { stand } = await createInGrace(ids);
      const { invoice } = await createInvoicedRenewal(stand, {
        stage: "CLOSED",
        failureCode: "CHALLENGE",
        ageMs: MS_PER_HOUR,
        purchase: { startedBy },
      });

      payCharges(stand);
      payInvoice(invoice, stand.clock.now());
      await expectAppliedInstead(stand, invoice, 0);
    },
  );

  it("applies his confirmed page whose message was left unfinished", async () => {
    const { stand } = await createInGrace(ids);

    await openConfirmation(stand);

    const invoice = await invoiceOfLastCharge(stand);

    stand.clock.advance(MS_PER_MINUTE);
    payInvoice(invoice, stand.clock.now());
    await loseMessage(stand, invoice);
    payCharges(stand);
    await expectAppliedInstead(stand, invoice, 1);
  });
});
