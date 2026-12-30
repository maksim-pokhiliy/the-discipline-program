import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  listRenewalPayments,
  payCharges,
  readRow,
  renew,
  runOf,
} from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { createConfirmationPage, createInGrace, REPEAT_AT } from "../../test/own-charge-fixtures";
import { type InvoicedPurchase } from "../../test/payment-fixtures";
import { MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { createProductOnSale, readPurchase } from "../../test/storefront-fixtures";
import { loseMessage } from "../../test/unfinished-messages";

const HALF_AN_HOUR = 30 * MS_PER_MINUTE;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createDueRepeat = async (): Promise<PurchaseStand> => {
  const { stand } = await createInGrace(ids);

  stand.clock.set(REPEAT_AT);
  payCharges(stand);
  stand.payment.hooks.onRemove = async () => undefined;

  return stand;
};

type Doubt = {
  name: string;
  cause: (stand: PurchaseStand, page: InvoicedPurchase) => Promise<void>;
  left: { stage: string; failureCode: string | null };
};

const DOUBTS: Doubt[] = [
  {
    name: "holds the money",
    cause: async (_stand, { invoice }) => {
      invoice.status = "HELD";
    },
    left: { stage: "CLAIMED", failureCode: null },
  },
  {
    name: "told of the payment and does not show it yet",
    cause: async (stand, { invoice }) => {
      payInvoice(invoice, stand.clock.now());
      await loseMessage(stand, invoice);
      invoice.status = "PROCESSING";
    },
    left: { stage: "CLAIMED", failureCode: null },
  },
  {
    name: "shows another amount",
    cause: async (_stand, { invoice }) => {
      invoice.facts = { ...invoice.facts, amountCents: 1 };
    },
    left: { stage: "UNCONFIRMED", failureCode: "MISMATCH" },
  },
];

describe("a confirmation page past its hour of which the bank leaves a doubt", () => {
  it.each(DOUBTS)("is not given up, and nothing is charged: it $name", async ({ cause, left }) => {
    const stand = await createDueRepeat();
    const page = await createConfirmationPage(stand);

    await cause(stand, page);
    await runOf(stand);

    expect(await readPurchase(page.purchase.id)).toMatchObject(left);
    expect(countCharges(stand)).toBe(0);
    expect(await readRow(stand)).toMatchObject({ status: "PAST_DUE" });
  });
});

describe("the automatic repeat beside a confirmation page of a product that shares a program", () => {
  const createSharedPage = async (endsInMs: number) => {
    const stand = await createDueRepeat();
    const onSale = await createProductOnSale(ids, { plans: stand.onSale.plans });

    return { stand, page: await createConfirmationPage({ ...stand, onSale }, { endsInMs }) };
  };

  it("keeps its date while the page waits", async () => {
    const { stand } = await createSharedPage(HALF_AN_HOUR);

    expect(await renew(stand)).toEqual({ kind: "NOT_CHARGED", reason: "IN_THE_WAY" });
    expect(await readRow(stand)).toMatchObject({ nextChargeAt: REPEAT_AT });
  });

  it("ends the page after its hour and is made", async () => {
    const { stand, page } = await createSharedPage(0);

    expect(await renew(stand)).toEqual({ kind: "PAID" });
    expect(await readPurchase(page.purchase.id)).toMatchObject({
      stage: "CLOSED",
      failureCode: "CHALLENGE",
    });
    expect(await listRenewalPayments(stand)).toHaveLength(1);
  });
});
