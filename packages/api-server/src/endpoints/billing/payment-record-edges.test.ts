import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  CARD_TOKEN,
  createInvoicedPurchase,
  type InvoicedPurchase,
  listCoachesOf,
  listLiveEnrollments,
  listTransactions,
  PAID_AT,
  PAID_PERIOD_END,
  readSubscriptionTo,
  storedCardOf,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_MINUTE,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { createPaidSubscription, readPurchase } from "../../test/storefront-fixtures";

import { encryptCardToken } from "./card-token-cipher";

const PERIOD_OVER = "billing.payment.period_over";

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const createPaid = async (
  autoRenew: boolean,
): Promise<{ stand: PurchaseStand; paid: InvoicedPurchase }> => {
  const stand = await createPurchaseStand(ids);
  const paid = await createInvoicedPurchase(stand, { autoRenew });

  payInvoice(paid.invoice, PAID_AT, autoRenew ? storedCardOf(stand.buyer.id) : null);
  stand.clock.set(new Date(PAID_AT.getTime() + MS_PER_MINUTE));

  return { stand, paid };
};

const deleteBuyer = async ({ buyer }: PurchaseStand): Promise<void> => {
  await cleanupRaw.user.update({ where: { id: buyer.id }, data: { deletedAt: PAID_AT } });
};

describe("a payment of a buyer who was deleted", () => {
  it("is recorded with its period and gives no renewal, card, program or coach", async () => {
    const { stand, paid } = await createPaid(true);
    const { buyer, onSale } = stand;
    const { linesOf } = observeBilling();

    await deleteBuyer(stand);
    await stand.webhook.receive(stand.payment.tell(paid.invoice));

    expect(await listTransactions(buyer.id)).toMatchObject([
      { kind: "INITIAL", periodStart: PAID_AT, periodEnd: PAID_PERIOD_END },
    ]);
    expect(await readSubscriptionTo(buyer.id, onSale)).toMatchObject({
      status: "ACTIVE",
      autoRenew: false,
      currentPeriodEnd: PAID_PERIOD_END,
      cardToken: null,
    });
    expect(await listLiveEnrollments(buyer.id)).toEqual([]);
    expect(await listCoachesOf(buyer.id)).toEqual([]);
    expect(await readPurchase(paid.purchase.id)).toMatchObject({
      stage: "PAID",
      deliveredAt: expect.any(Date),
    });
    expect(linesOf("billing.delivery.incomplete")).toMatchObject([
      { data: { purchaseId: paid.purchase.id, missing: "ATHLETE_DELETED" } },
    ]);
    expect(linesOf("billing.payment.card_missing")).toEqual([]);
  });

  it("ends the renewal of the row it extends and takes its card", async () => {
    const { stand, paid } = await createPaid(false);
    const { buyer, onSale } = stand;

    await createPaidSubscription(buyer.id, onSale, {
      autoRenew: true,
      currentPeriodStart: new Date(PAID_AT.getTime() - 18 * MS_PER_DAY),
      currentPeriodEnd: new Date(PAID_AT.getTime() + 10 * MS_PER_DAY),
      cardToken: encryptCardToken(CARD_TOKEN, buyer.id),
    });
    await deleteBuyer(stand);
    await stand.webhook.receive(stand.payment.tell(paid.invoice));

    expect(await readSubscriptionTo(buyer.id, onSale)).toMatchObject({
      status: "ACTIVE",
      autoRenew: false,
      cardToken: null,
    });
  });
});

describe("a payment that is applied after its whole period", () => {
  it.each([
    ["is reported once at the end of it", 0, 1],
    ["is not reported a millisecond before", -1, 0],
  ])("%s", async (_name, delayMs, count) => {
    const { stand, paid } = await createPaid(false);
    const { linesOf, reports } = observeBilling();

    stand.clock.set(new Date(PAID_PERIOD_END.getTime() + delayMs));
    await stand.webhook.receive(stand.payment.tell(paid.invoice));
    await stand.webhook.receive(
      stand.payment.tell(paid.invoice, { told: { modifiedAt: PAID_PERIOD_END } }),
    );

    expect(linesOf(PERIOD_OVER)).toHaveLength(count);
    expect(reports).toHaveLength(count);
  });
});
