import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { outcomeOf } from "../../test/concurrency";
import { refundInvoice } from "../../test/fake-payment";
import { listTransactions } from "../../test/payment-fixtures";
import { MS_PER_DAY, MS_PER_MINUTE } from "../../test/purchase-stand";
import {
  after,
  createPaidRenewal,
  createSubscriber,
  NEXT_PERIOD_END,
  PERIOD_END,
} from "../../test/renewal-fixtures";
import { SETTLEMENT_DOORS } from "../../test/settlement-doors";
import { readSubscription } from "../../test/storefront-fixtures";

const RETURNED_IN_PART = 40_000;

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const createRenewed = async () => {
  const subscriber = await createSubscriber(ids, {
    subscription: { currentPeriodStart: PERIOD_END, currentPeriodEnd: NEXT_PERIOD_END },
  });
  const { stand, subscription } = subscriber;

  stand.clock.advance(MS_PER_DAY);

  const renewal = await createPaidRenewal(stand, subscription.id, {
    paidAt: after(PERIOD_END, MS_PER_MINUTE),
    periodStart: PERIOD_END,
    periodEnd: NEXT_PERIOD_END,
  });

  return { stand, subscription, renewal };
};

const listKinds = async (userId: string) =>
  (await listTransactions(userId)).map(({ kind, providerTxId, amountCents }) => ({
    kind,
    providerTxId,
    amountCents,
  }));

describe("a refund of a paid charge", () => {
  it.each(SETTLEMENT_DOORS)(
    "in full takes back the days that were left and stops the charges, %s",
    async (_name, settle) => {
      const { stand, subscription, renewal } = await createRenewed();
      const { providerRef } = renewal.invoice;
      const now = stand.clock.now();

      refundInvoice(renewal.invoice, now);
      expect(await outcomeOf(settle(stand, renewal))).toMatchObject({ kind: "answered" });

      expect(await listKinds(stand.buyer.id)).toMatchObject([
        { kind: "INITIAL" },
        { kind: "RENEWAL", providerTxId: providerRef },
        { kind: "REFUND", providerTxId: providerRef, amountCents: renewal.purchase.amountCents },
      ]);
      expect(await readSubscription(subscription.id)).toMatchObject({
        status: "EXPIRED",
        autoRenew: false,
        cardToken: null,
        currentPeriodEnd: now,
        endedAt: now,
      });
    },
  );

  it.each(SETTLEMENT_DOORS)(
    "in part is written down and leaves the row as it was, %s",
    async (_name, settle) => {
      const { stand, subscription, renewal } = await createRenewed();
      const { providerRef } = renewal.invoice;

      refundInvoice(renewal.invoice, stand.clock.now(), RETURNED_IN_PART);
      expect(await outcomeOf(settle(stand, renewal))).toMatchObject({ kind: "answered" });

      expect(await listKinds(stand.buyer.id)).toMatchObject([
        { kind: "INITIAL" },
        { kind: "RENEWAL", providerTxId: providerRef },
        { kind: "REFUND", providerTxId: providerRef, amountCents: RETURNED_IN_PART },
      ]);
      expect(await readSubscription(subscription.id)).toEqual(subscription);
    },
  );
});
