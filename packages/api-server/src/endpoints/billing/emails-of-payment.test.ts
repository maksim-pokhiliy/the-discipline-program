import { type PurchaseKind } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { payInvoice } from "../../test/fake-payment";
import { setPassword } from "../../test/order-fixtures";
import { LAPSE_MS, listOwedEmails } from "../../test/owed-email-reads";
import { createInvoicedPurchase, storedCardOf } from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_DAY } from "../../test/purchase-stand";
import {
  after,
  createRenewingSubscription,
  NEXT_PERIOD_END,
  type RenewingOptions,
} from "../../test/renewal-fixtures";
import { settleByMessage } from "../../test/settlement-doors";

const END_AFTER_A_WEEK_AND_A_PERIOD = new Date("2027-04-14T11:00:00.000Z");
const END_AFTER_A_LATE_PAYMENT_IN_THE_GRACE = new Date("2027-04-06T11:00:00.000Z");
const ONE_OFF = { autoRenew: false, cardToken: null };

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

type PurchaseCase = {
  name: string;
  row: RenewingOptions | null;
  kind: PurchaseKind;
  autoRenew: boolean;
  accessEndsAt: Date;
};

const PURCHASES: PurchaseCase[] = [
  {
    name: "a new one-off purchase",
    row: null,
    kind: "NEW",
    autoRenew: false,
    accessEndsAt: NEXT_PERIOD_END,
  },
  {
    name: "a new purchase that renews",
    row: null,
    kind: "NEW",
    autoRenew: true,
    accessEndsAt: NEXT_PERIOD_END,
  },
  {
    name: "a one-off extension",
    row: { form: "running", subscription: ONE_OFF },
    kind: "EXTENSION",
    autoRenew: false,
    accessEndsAt: END_AFTER_A_WEEK_AND_A_PERIOD,
  },
  {
    name: "an extension that renews",
    row: { form: "running", subscription: ONE_OFF },
    kind: "EXTENSION",
    autoRenew: true,
    accessEndsAt: END_AFTER_A_WEEK_AND_A_PERIOD,
  },
  {
    name: "a one-off payment in the grace",
    row: { form: "in-grace" },
    kind: "PAY_NOW",
    autoRenew: false,
    accessEndsAt: END_AFTER_A_LATE_PAYMENT_IN_THE_GRACE,
  },
  {
    name: "a payment in the grace that renews",
    row: { form: "in-grace" },
    kind: "PAY_NOW",
    autoRenew: true,
    accessEndsAt: END_AFTER_A_LATE_PAYMENT_IN_THE_GRACE,
  },
];

describe("the email of an applied purchase", () => {
  it.each(PURCHASES)(
    "tells the amount, the end and the next charge once: $name",
    async ({ row, kind, autoRenew, accessEndsAt }) => {
      const stand = await createPurchaseStand(ids);
      const { buyer, onSale, clock } = stand;

      if (row !== null) {
        await createRenewingSubscription(stand, row);
      }

      const paid = await createInvoicedPurchase(stand, { kind, autoRenew });
      const { purchase, invoice } = paid;

      payInvoice(invoice, clock.now(), autoRenew ? storedCardOf(buyer.id) : null);
      await settleByMessage(stand, paid);

      expect(await listOwedEmails(buyer.id)).toEqual([
        {
          eventKey: `active:${purchase.id}`,
          kind: "ACTIVE",
          facts: {
            productTitle: onSale.product.title,
            amountCents: purchase.amountCents,
            currency: "UAH",
            accessEndsAt,
            nextChargeAt: autoRenew ? accessEndsAt : null,
            isCanceled: false,
          },
          createdAt: clock.now(),
          lapsesAt: after(clock.now(), LAPSE_MS),
        },
      ]);
    },
  );

  it("lapses with the access when that ends sooner than three days", async () => {
    const stand = await createPurchaseStand(ids);

    await setPassword(stand.buyer.id);

    const accessEndsAt = after(stand.clock.now(), MS_PER_DAY);
    const paid = await createInvoicedPurchase(stand, { periodCount: 1, periodUnit: "DAY" });

    payInvoice(paid.invoice, stand.clock.now());
    await settleByMessage(stand, paid);

    expect(await listOwedEmails(stand.buyer.id)).toMatchObject([
      { kind: "ACTIVE", facts: { accessEndsAt }, lapsesAt: accessEndsAt },
    ]);
  });
});
