import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  DECLINED_BY_BANK,
  errorOfReply,
  failReads,
  listRenewalPayments,
  readRow,
} from "../../test/billing-run-fixtures";
import { outcomeOf } from "../../test/concurrency";
import { failInvoice, type LedgerInvoice, payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  createConfirmationPage,
  createInGrace,
  createOwnRecord,
  endPagesOnRemoval,
  GRACE_OPENED_AT,
  isAthleteLockFree,
  PAID_ONWARDS_TO,
  periodOf,
  PROCESSING_409,
  withoutUpdatedAt,
} from "../../test/own-charge-fixtures";
import { MS_PER_HOUR, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { settleByMessage } from "../../test/settlement-doors";
import {
  createPlanOnSale,
  createProductOnSale,
  type ProductOnSale,
  readPurchase,
} from "../../test/storefront-fixtures";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const start = ({ api, buyer }: PurchaseStand, { price }: ProductOnSale) =>
  outcomeOf(api.start(buyer.id, { priceId: price.id, autoRenew: false }));

const PRODUCTS: [name: string, productOf: (stand: PurchaseStand) => Promise<ProductOnSale>][] = [
  ["the same product", async ({ onSale }) => onSale],
  [
    "a product that shares a program",
    async ({ onSale }) =>
      createProductOnSale(ids, { plans: [...onSale.plans, await createPlanOnSale(ids)] }),
  ],
];

const HOURS: [name: string, endsInMs: number][] = [
  ["within its hour", 40 * MS_PER_MINUTE],
  ["after its hour", 0],
];

const everyCase = PRODUCTS.flatMap(([product, productOf]) =>
  HOURS.map(([hour, endsInMs]) => ({ product, productOf, hour, endsInMs })),
);

const createWaitingPage = async (
  productOf: (stand: PurchaseStand) => Promise<ProductOnSale>,
  endsInMs = 40 * MS_PER_MINUTE,
) => {
  const { stand } = await createInGrace(ids);
  const page = await createConfirmationPage(stand, { endsInMs });

  return { stand, page, asked: await productOf(stand), rowBefore: await readRow(stand) };
};

const expectNewPage = async (stand: PurchaseStand, asked: ProductOnSale): Promise<void> => {
  const outcome = await start(stand, asked);

  expect(outcome).toMatchObject({
    kind: "answered",
    answer: { pageUrl: stand.payment.invoices.at(-1)?.pageUrl },
  });
  expect(stand.payment.countCalls("createPurchase")).toBe(1);
};

describe("a start of a new card over a confirmation page that the bank lets go", () => {
  it.each(everyCase)(
    "closes the page as not confirmed and goes on: $product, $hour",
    async ({ productOf, endsInMs }) => {
      const { stand, page, asked, rowBefore } = await createWaitingPage(productOf, endsInMs);

      endPagesOnRemoval(stand);
      await expectNewPage(stand, asked);

      expect(await readPurchase(page.purchase.id)).toMatchObject({
        stage: "CLOSED",
        failureCode: "CHALLENGE",
      });
      expect(withoutUpdatedAt(await readRow(stand))).toEqual(withoutUpdatedAt(rowBefore));
    },
  );

  it("goes on as well when the bank tells that the payment failed", async () => {
    const { stand, page, asked } = await createWaitingPage(async ({ onSale }) => onSale);

    stand.payment.hooks.onRemove = async (invoice) =>
      failInvoice(invoice, stand.clock.now(), DECLINED_BY_BANK);
    await expectNewPage(stand, asked);

    expect(await readPurchase(page.purchase.id)).toMatchObject({
      stage: "CLOSED",
      failureCode: "CHALLENGE",
    });
  });

  it("asks for the removal first, then reads, and holds no lock meanwhile", async () => {
    const { stand, page, asked } = await createWaitingPage(async ({ onSale }) => onSale);
    const seen: [string, boolean | undefined][] = [];

    stand.payment.hooks.onRemove = async (invoice) => {
      seen.push(["remove", await isAthleteLockFree(stand)]);
      invoice.status = "EXPIRED";
    };
    stand.payment.hooks.beforeFetch = async ({ providerRef }) => {
      if (providerRef === page.invoice.providerRef) {
        seen.push(["read", await isAthleteLockFree(stand)]);
      }
    };
    await start(stand, asked);

    expect(seen).toEqual([
      ["remove", true],
      ["read", true],
    ]);
  });
});

describe("a start of a new card over a confirmation page that still waits at the bank", () => {
  const ANSWERS: [name: string, remove: (invoice: LedgerInvoice) => Promise<void>][] = [
    ["changes nothing", async () => undefined],
    [
      "is refused",
      async () => {
        throw await errorOfReply(400);
      },
    ],
  ];
  const CASES = PRODUCTS.flatMap(([product, productOf]) =>
    ANSWERS.map(([answer, remove]) => ({ product, productOf, answer, remove })),
  );

  it.each(CASES)(
    "is told to wait and leaves the page and its hour when the removal $answer: $product",
    async ({ productOf, remove }) => {
      const { stand, page, asked } = await createWaitingPage(productOf);

      stand.payment.hooks.onRemove = remove;

      expect(await start(stand, asked)).toMatchObject(PROCESSING_409);
      expect(stand.payment.countCalls("removePurchase")).toBe(1);
      expect(stand.payment.countCalls("createPurchase")).toBe(0);

      const { stage, failureCode, pageUrl, providerRef, expiresAt } = page.purchase;

      expect(await readPurchase(page.purchase.id)).toMatchObject({
        stage,
        failureCode,
        pageUrl,
        providerRef,
        expiresAt,
      });
    },
  );

  it.each(PRODUCTS)("goes on once the hour of the page is over: %s", async (_name, productOf) => {
    const { stand, page, asked } = await createWaitingPage(productOf, 0);

    await expectNewPage(stand, asked);
    expect(await readPurchase(page.purchase.id)).toMatchObject({
      stage: "CLOSED",
      failureCode: "CHALLENGE",
    });
  });
});

describe("a start of a new card over a confirmation page that was paid", () => {
  const whenRemoved = (stand: PurchaseStand): void => {
    stand.payment.hooks.onRemove = async (invoice) => payInvoice(invoice, stand.clock.now());
  };

  it.each(everyCase)(
    "applies it once and sells nothing: $product, $hour",
    async ({ productOf, endsInMs }) => {
      const { stand, page, asked } = await createWaitingPage(productOf, endsInMs);

      whenRemoved(stand);

      expect(await start(stand, asked)).toMatchObject(PROCESSING_409);
      expect(await readPurchase(page.purchase.id)).toMatchObject({ stage: "PAID" });
      expect((await listRenewalPayments(stand)).map(periodOf)).toEqual([
        { periodStart: GRACE_OPENED_AT, periodEnd: PAID_ONWARDS_TO },
      ]);
      expect(stand.payment.countCalls("createPurchase")).toBe(0);
      expect(countCharges(stand)).toBe(0);
    },
  );
});

describe("a start of a new card after a closed confirmation page that was paid late", () => {
  it("applies the payment once, whose message was lost, and opens no page", async () => {
    const { stand, page, asked } = await createWaitingPage(
      async ({ onSale }) => onSale,
      -10 * MS_PER_MINUTE,
    );

    await cleanupRaw.purchase.update({
      where: { id: page.purchase.id },
      data: { stage: "CLOSED", failureCode: "CHALLENGE" },
    });
    payInvoice(page.invoice, stand.clock.now());

    expect(await start(stand, asked)).toMatchObject(PROCESSING_409);
    expect(stand.payment.countCalls("createPurchase")).toBe(0);
    expect(await readPurchase(page.purchase.id)).toMatchObject({ stage: "PAID" });

    await settleByMessage(stand, page);

    expect((await listRenewalPayments(stand)).map(periodOf)).toEqual([
      { periodStart: GRACE_OPENED_AT, periodEnd: PAID_ONWARDS_TO },
    ]);
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      currentPeriodEnd: PAID_ONWARDS_TO,
    });
    expect(countCharges(stand)).toBe(0);
  });
});

describe("a start of a new card that cannot learn how the page stands", () => {
  it("ends as the outage it is and opens no page", async () => {
    const { stand, page, asked } = await createWaitingPage(async ({ onSale }) => onSale);

    endPagesOnRemoval(stand);
    failReads(stand, new TimeoutError("monobank did not answer in time"));

    expect(await start(stand, asked)).toMatchObject({ code: "TIMEOUT", statusCode: 504 });
    expect(stand.payment.countCalls("createPurchase")).toBe(0);
    expect(await readPurchase(page.purchase.id)).toMatchObject({ stage: "CLAIMED" });
  });
});

describe("a start of a new card over an attempt that has no page", () => {
  it.each(PRODUCTS)("is told to wait and asks the bank nothing: %s", async (_name, productOf) => {
    const { stand } = await createInGrace(ids);
    const attempt = await createOwnRecord(stand, "CLAIMED", { ageMs: MS_PER_HOUR });

    expect(await start(stand, await productOf(stand))).toMatchObject(PROCESSING_409);
    expect(stand.payment.calls).toEqual([]);
    expect(await readPurchase(attempt.id)).toEqual(attempt);
  });
});
