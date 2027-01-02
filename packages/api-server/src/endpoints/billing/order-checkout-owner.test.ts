import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import { refundInvoice } from "../../test/fake-payment";
import {
  cleanupOrderFixtures,
  createHolder,
  createOrderStand,
  readOrder,
} from "../../test/order-fixtures";
import { openCheckout, payPage, startAsHolder, tellOrder } from "../../test/order-flows";
import { MS_PER_HOUR, MS_PER_MINUTE } from "../../test/purchase-stand";
import { listPurchases } from "../../test/storefront-fixtures";

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const createHolderStand = async () => {
  const stand = await createOrderStand(ids);
  const holder = await createHolder(ids);

  return { stand, holder, started: await startAsHolder(stand, holder) };
};

const codeOf = (location: string): string | null => new URL(location).searchParams.get("purchase");

describe("one order opened by two accounts at once", () => {
  it("belongs to one of them, and the other opens nothing", async () => {
    const { stand, holder, started } = await createHolderStand();
    const other = await createHolder(ids);
    const accounts = [holder, other];
    const locations = await Promise.all(
      accounts.map(async ({ id }) => {
        const { location } = await stand.orders.openForAthlete(started.orderId, id);

        return location;
      }),
    );

    expect(stand.payment.invoices).toHaveLength(1);

    const page = stand.payment.invoices[0]?.pageUrl;
    const winner = accounts[locations.findIndex((location) => location === page)];
    const loser = accounts.find((account) => account !== winner);
    const refused = locations.filter((location) => location !== page);

    expect(refused.map(codeOf)).toEqual(["LINK_UNKNOWN"]);
    expect(await listPurchases(loser?.id ?? "")).toEqual([]);
    expect(await listPurchases(winner?.id ?? "")).toMatchObject([
      { id: (await readOrder(started.orderId)).purchaseId },
    ]);
  });
});

describe("an order of an account holder opened after he paid", () => {
  it("opens no second page when the payment was not heard of yet", async () => {
    const { stand, holder, started } = await createHolderStand();
    const opened = await openCheckout(stand, started);

    payPage(stand, opened);

    const { location } = await stand.orders.openForAthlete(started.orderId, holder.id);

    expect(codeOf(location)).toBe("ALREADY_YOURS");
    expect(stand.payment.countCalls("createPurchase")).toBe(1);
    expect(await listPurchases(holder.id)).toMatchObject([{ stage: "PAID" }]);
  });

  it("opens a new page with a new secret when the payment was returned in full", async () => {
    const { stand, started } = await createHolderStand();
    const first = await openCheckout(stand, started);

    payPage(stand, first);
    await tellOrder(stand, first);
    refundInvoice(first.invoice, stand.clock.now());
    await tellOrder(stand, first);

    const second = await openCheckout(stand, started);

    expect(second.location).not.toBe(first.location);
    expect(await stand.orders.readStatus(second.secret)).toMatchObject({ state: "CHECKING" });
  });
});

describe("a page opened on the platform after the page of the order was over", () => {
  it("takes the place of that page, and the old secret is dead", async () => {
    const { stand, holder, started } = await createHolderStand();
    const first = await openCheckout(stand, started);

    first.invoice.status = "EXPIRED";
    stand.clock.advance(MS_PER_HOUR + MS_PER_MINUTE);

    const { pageUrl } = await stand.api.start(holder.id, {
      priceId: stand.onSale.price.id,
      autoRenew: false,
    });

    expect(await stand.orders.openForAthlete(started.orderId, holder.id)).toEqual({
      location: pageUrl,
    });
    expect(await outcomeOf(stand.orders.readStatus(first.secret))).toMatchObject({
      kind: "refused",
      statusCode: 404,
    });
  });
});

describe("a failure of our own on the way to the page", () => {
  it("is reported with the id of the order", async () => {
    const { stand, holder, started } = await createHolderStand();

    stand.payment.hooks.beforeCreate = async () => {
      throw new TypeError("a synthetic failure");
    };

    const { location } = await stand.orders.openForAthlete(started.orderId, holder.id);

    expect(codeOf(location)).toBe("PAYMENTS_DOWN");
    expect(observers.linesOf("billing.order.not_opened")).toHaveLength(1);
  });
});
