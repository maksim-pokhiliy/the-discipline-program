import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  DECLINED_BY_BANK,
  declineCharges,
  listRenewalPayments,
  payCharges,
  readRow,
  runOf,
} from "../../test/billing-run-fixtures";
import { outcomeOf } from "../../test/concurrency";
import { failInvoice } from "../../test/fake-payment";
import {
  createClosedCharges,
  createConfirmationPage,
  createInGrace,
  GRACE_OPENED_AT,
  PAID_ONWARDS_TO,
  periodOf,
  REPEAT_AT,
  retryOutcome,
  withoutUpdatedAt,
} from "../../test/own-charge-fixtures";
import { type InvoicedPurchase } from "../../test/payment-fixtures";
import { MS_PER_MINUTE, PURCHASE_NOW, type PurchaseStand } from "../../test/purchase-stand";
import { readPurchase } from "../../test/storefront-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const NOT_BY_CARD = "82";
const FOUR_DECLINES = Array.from({ length: 4 }, () => DECLINED_BY_BANK);

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createLastAttemptOnItsPage = async ({ now = PURCHASE_NOW, endsInMs = 0 } = {}) => {
  const { stand } = await createInGrace(ids);

  stand.clock.set(now);
  await createClosedCharges(stand, FOUR_DECLINES);

  const page = await createConfirmationPage(stand, { endsInMs });

  stand.payment.hooks.onRemove = async (invoice) =>
    failInvoice(invoice, stand.clock.now(), NOT_BY_CARD);

  return { stand, page };
};

const expectClosedWithCodeOfBank = async ({
  purchase,
}: Pick<InvoicedPurchase, "purchase">): Promise<void> => {
  expect(await readPurchase(purchase.id)).toMatchObject({
    stage: "CLOSED",
    failureCode: NOT_BY_CARD,
  });
};

const retriesLeftOf = async ({ buyer, clock }: PurchaseStand): Promise<number | undefined> => {
  const { subscriptions } = await createBillingSubscriptionApi({ now: clock.now }).list(buyer.id);

  return subscriptions[0]?.retriesLeft;
};

describe("a confirmation page that failed for a reason that does not blame the card", () => {
  it.each([
    ["within its hour", 40 * MS_PER_MINUTE],
    ["after its hour", 0],
  ])("is not counted, and a start of a new card goes on: %s", async (_name, endsInMs) => {
    const { stand, page } = await createLastAttemptOnItsPage({ endsInMs });
    const { api, buyer, onSale, payment } = stand;
    const started = await outcomeOf(
      api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false }),
    );

    expect(started).toMatchObject({
      kind: "answered",
      answer: { pageUrl: payment.invoices.at(-1)?.pageUrl },
    });
    expect(payment.countCalls("createPurchase")).toBe(1);
    await expectClosedWithCodeOfBank(page);
    expect(await retriesLeftOf(stand)).toBe(1);
  });

  it("is not counted, and the own attempt that ends it is made as the fifth", async () => {
    const { stand, page } = await createLastAttemptOnItsPage();

    declineCharges(stand);

    expect(await retryOutcome(stand)).toEqual({
      kind: "answered",
      answer: { outcome: "DECLINED" },
    });
    expect(countCharges(stand)).toBe(1);
    await expectClosedWithCodeOfBank(page);
    expect(await retriesLeftOf(stand)).toBe(0);
  });

  it("is not counted by the run at the end of its hour, which moves no date of the row", async () => {
    const { stand, page } = await createLastAttemptOnItsPage();
    const rowBefore = withoutUpdatedAt(await readRow(stand));

    await runOf(stand);

    await expectClosedWithCodeOfBank(page);
    expect(await retriesLeftOf(stand)).toBe(1);
    expect(withoutUpdatedAt(await readRow(stand))).toEqual(rowBefore);
  });

  it("lets the automatic repeat that is due be made in the run that ends it", async () => {
    const { stand, page } = await createLastAttemptOnItsPage({ now: REPEAT_AT });

    payCharges(stand);
    await runOf(stand);

    await expectClosedWithCodeOfBank(page);
    expect(countCharges(stand)).toBe(1);
    expect((await listRenewalPayments(stand)).map(periodOf)).toEqual([
      { periodStart: GRACE_OPENED_AT, periodEnd: PAID_ONWARDS_TO },
    ]);
  });
});
