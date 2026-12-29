import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { refundInvoice } from "../../test/fake-payment";
import { MS_PER_DAY } from "../../test/purchase-stand";
import { createInvoicedRenewal, createSubscriber } from "../../test/renewal-fixtures";
import { settleByRead } from "../../test/settlement-doors";
import { readPurchase, readSubscription } from "../../test/storefront-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

describe("a cancel of an ended row whose closed charge was returned", () => {
  it("records no instant, for no payment may come", async () => {
    const { stand, subscription } = await createSubscriber(ids, { form: "expired" });
    const charge = await createInvoicedRenewal(stand, { ageMs: MS_PER_DAY });

    refundInvoice(charge.invoice, stand.clock.now());
    await settleByRead(stand, charge);
    expect(await readPurchase(charge.purchase.id)).toMatchObject({
      stage: "CLOSED",
      deliveredAt: expect.any(Date),
    });

    await createBillingSubscriptionApi({ now: stand.clock.now }).cancel(
      stand.buyer.id,
      subscription.id,
    );

    expect(await readSubscription(subscription.id)).toMatchObject({ canceledAt: null });
  });
});
