import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { listRenewals, payCharges, runOf } from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { LAPSE_MS, listOwedEmails } from "../../test/owed-email-reads";
import { createInvoicedPurchase } from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  type PurchaseStand,
} from "../../test/purchase-stand";
import {
  after,
  createInvoicedRenewal,
  createRenewingSubscription,
  NEXT_PERIOD_END,
  type RenewingOptions,
} from "../../test/renewal-fixtures";
import { settleByMessage } from "../../test/settlement-doors";

const END_AFTER_A_WEEK_AND_A_PERIOD = new Date("2027-04-14T11:00:00.000Z");
const ASKED_AFTER_MS = 10 * MS_PER_MINUTE;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createStandWith = async (row: RenewingOptions): Promise<PurchaseStand> => {
  const stand = await createPurchaseStand(ids);

  await createRenewingSubscription(stand, row);

  return stand;
};

const payChargeOfAWhileAgo = async (stand: PurchaseStand, startedBy: "RUN" | "ATHLETE") => {
  const charge = await createInvoicedRenewal(stand, { purchase: { startedBy } });

  stand.clock.advance(ASKED_AFTER_MS);
  payInvoice(charge.invoice, stand.clock.now());

  return charge;
};

type RenewalCase = { door: string; pay: (stand: PurchaseStand) => Promise<unknown> };

const RENEWALS: RenewalCase[] = [
  {
    door: "a charge of the run, by its reply",
    pay: async (stand) => {
      payCharges(stand);
      await runOf(stand);
    },
  },
  {
    door: "a charge of the run, by a message",
    pay: async (stand) => settleByMessage(stand, await payChargeOfAWhileAgo(stand, "RUN")),
  },
  {
    door: "a charge of the run, by a question",
    pay: async (stand) => {
      await payChargeOfAWhileAgo(stand, "RUN");
      await runOf(stand);
    },
  },
  {
    door: "an own attempt, by a question",
    pay: async (stand) => {
      await payChargeOfAWhileAgo(stand, "ATHLETE");
      await runOf(stand);
    },
  },
];

describe("the email of a renewal", () => {
  it.each(RENEWALS)(
    "tells the amount, the new end and the next charge once: $door",
    async (row) => {
      const stand = await createStandWith({});
      const { buyer, onSale, clock } = stand;

      await row.pay(stand);

      const [charge] = await listRenewals(stand);

      expect(await listOwedEmails(buyer.id)).toEqual([
        {
          eventKey: `renewed:${charge?.id}`,
          kind: "RENEWED",
          facts: {
            productTitle: onSale.product.title,
            amountCents: onSale.price.amountCents,
            currency: "UAH",
            accessEndsAt: NEXT_PERIOD_END,
            nextChargeAt: NEXT_PERIOD_END,
            isCanceled: false,
          },
          createdAt: clock.now(),
          lapsesAt: after(clock.now(), LAPSE_MS),
        },
      ]);
    },
  );
});

const CANCELLED_AFTER_THE_PAYMENT: RenewingOptions = {
  form: "cancelled",
  subscription: { canceledAt: new Date("2027-03-10T12:00:01.000Z") },
};

const payPageBeforeTheCancel = async (stand: PurchaseStand): Promise<void> => {
  const page = await createInvoicedPurchase(stand, { autoRenew: true, kind: "EXTENSION" });

  payInvoice(page.invoice, stand.clock.now());
  stand.clock.advance(MS_PER_HOUR);
  await settleByMessage(stand, page);
};

const payCharge = async (stand: PurchaseStand): Promise<void> => {
  await settleByMessage(stand, await payChargeOfAWhileAgo(stand, "RUN"));
};

const WITHOUT_A_NEXT_CHARGE = [
  {
    name: "a purchase on a cancelled row",
    row: CANCELLED_AFTER_THE_PAYMENT,
    pay: payPageBeforeTheCancel,
    told: { kind: "ACTIVE", facts: { isCanceled: true } },
  },
  {
    name: "a renewal on a cancelled row",
    row: CANCELLED_AFTER_THE_PAYMENT,
    pay: payCharge,
    told: { kind: "RENEWED", facts: { isCanceled: true } },
  },
  {
    name: "a renewal on a row that renews no more",
    row: { form: "running", subscription: { autoRenew: false, cardToken: null } },
    pay: payCharge,
    told: { kind: "RENEWED", facts: { isCanceled: false } },
  },
] satisfies {
  name: string;
  row: RenewingOptions;
  pay: (stand: PurchaseStand) => Promise<void>;
  told: { kind: string; facts: { isCanceled: boolean } };
}[];

describe("the email of a payment on a row that is not charged again", () => {
  it.each(WITHOUT_A_NEXT_CHARGE)("names no next charge: $name", async ({ row, pay, told }) => {
    const stand = await createStandWith(row);

    await pay(stand);

    expect(await listOwedEmails(stand.buyer.id)).toMatchObject([
      {
        kind: told.kind,
        facts: {
          accessEndsAt: END_AFTER_A_WEEK_AND_A_PERIOD,
          nextChargeAt: null,
          ...told.facts,
        },
      },
    ]);
  });
});
