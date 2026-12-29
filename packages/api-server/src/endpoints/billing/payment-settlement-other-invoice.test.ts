import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { createNeighbour, listRenewalPayments, readRow } from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { createInvoicedPurchase, type InvoicedPurchase } from "../../test/payment-fixtures";
import { type PurchaseStand } from "../../test/purchase-stand";
import { createInvoicedRenewal, createSubscriber } from "../../test/renewal-fixtures";
import { settleByRead } from "../../test/settlement-doors";
import { readPurchase } from "../../test/storefront-fixtures";

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createWithPaidOther = async (create: (stand: PurchaseStand) => Promise<InvoicedPurchase>) => {
  const { stand, subscription } = await createSubscriber(ids);
  const mine = await create(stand);
  const other = await createInvoicedRenewal(await createNeighbour(ids, stand));

  payInvoice(other.invoice, stand.clock.now());

  return { stand, subscription, mine, other };
};

const expectNothingGranted = async ({
  stand,
  subscription,
  other,
}: Awaited<ReturnType<typeof createWithPaidOther>>): Promise<void> => {
  expect(await readPurchase(other.purchase.id)).toEqual(other.purchase);
  expect(await readRow(stand)).toEqual(subscription);
  expect(await listRenewalPayments(stand)).toEqual([]);
};

const HOLDING: [name: string, create: (stand: PurchaseStand) => Promise<InvoicedPurchase>][] = [
  ["a charge", (stand) => createInvoicedRenewal(stand)],
  ["a page", (stand) => createInvoicedPurchase(stand)],
];

describe("a paid invoice of another purchase", () => {
  it.each(HOLDING)(
    "is refused unread by the record that holds its own: %s",
    async (_name, create) => {
      const world = await createWithPaidOther(create);
      const { stand, mine, other } = world;

      expect(await settleByRead(stand, { ...mine, invoice: other.invoice })).toBe(
        "INVOICE_MISMATCH",
      );
      expect(stand.payment.calls).toEqual([]);
      expect(await readPurchase(mine.purchase.id)).toEqual(mine.purchase);
      expect(observers.linesOf("billing.webhook.mismatch")).toMatchObject([
        {
          data: {
            purchaseId: mine.purchase.id,
            providerRef: other.invoice.providerRef,
            field: "invoice",
          },
        },
      ]);
      await expectNothingGranted(world);
    },
  );

  it("is refused by its reference when the charge holds none, which goes to a person", async () => {
    const world = await createWithPaidOther((stand) =>
      createInvoicedRenewal(stand, { isRefStored: false }),
    );
    const { stand, mine, other } = world;

    expect(await settleByRead(stand, { ...mine, invoice: other.invoice })).toBe("INVOICE_MISMATCH");
    expect(await readPurchase(mine.purchase.id)).toMatchObject({
      stage: "UNCONFIRMED",
      failureCode: "MISMATCH",
      providerRef: null,
    });
    expect(observers.linesOf("billing.webhook.mismatch")).toMatchObject([
      { data: { purchaseId: mine.purchase.id, field: "reference" } },
    ]);
    await expectNothingGranted(world);
  });
});
