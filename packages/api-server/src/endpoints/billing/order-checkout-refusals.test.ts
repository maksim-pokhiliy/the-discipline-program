import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  BadGatewayError,
  InternalServerError,
  ServiceUnavailableError,
  TimeoutError,
} from "@repo/errors";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createHolder,
  createOrderStand,
  type OrderStand,
} from "../../test/order-fixtures";
import {
  openCheckout,
  openOrder,
  payPage,
  SITE_URL,
  startAsHolder,
  tellOrder,
} from "../../test/order-flows";
import { MS_PER_SECOND } from "../../test/purchase-stand";
import {
  createRenewalRecord,
  createRenewingSubscription,
  createSecondCover,
} from "../../test/renewal-fixtures";
import { createTestPurchase, listPurchases } from "../../test/storefront-fixtures";

const LONGEST_WAIT_MS = 35 * MS_PER_SECOND;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const createHolderStand = async (overrides: Parameters<typeof startAsHolder>[2] = {}) => {
  const base = await createOrderStand(ids);
  const holder = await createHolder(ids, { name: "Test Holder" });
  const stand = { ...base, buyer: holder };

  return {
    stand,
    holder,
    started: await startAsHolder(stand, holder, { locale: "uk", ...overrides }),
  };
};

type HolderStand = Awaited<ReturnType<typeof createHolderStand>>;

const leadFrom = async ({ stand, holder, started }: HolderStand) => {
  const { location } = await stand.orders.openForAthlete(started.orderId, holder.id);
  const { origin, pathname, searchParams } = new URL(location);

  for (const kept of [started.orderId, holder.email, encodeURIComponent(holder.email), "Holder"]) {
    expect(location).not.toContain(kept);
  }

  return { page: origin + pathname, params: Object.fromEntries(searchParams) };
};

const dialogOf = ({ onSale }: OrderStand, params: Record<string, string>) => ({
  page: `${SITE_URL}/storefront`,
  params: { program: onSale.product.slug, renew: "0", lang: "uk", ...params },
});

const throwing = (error: Error) => async (): Promise<void> => {
  throw error;
};

describe("an account holder who has the program already", () => {
  it("is told so without a date when it renews by itself", async () => {
    const world = await createHolderStand({ autoRenew: true, locale: "en" });

    await createRenewingSubscription(world.stand, { form: "running" });

    expect(await leadFrom(world)).toEqual(
      dialogOf(world.stand, { purchase: "ALREADY_YOURS", renew: "1", lang: "en" }),
    );
    expect(world.stand.payment.countCalls("createPurchase")).toBe(0);
  });

  it("is told until when, by the days of Kyiv, when another program covers it to its end", async () => {
    const world = await createHolderStand();

    await createSecondCover(ids, world.stand, {
      autoRenew: false,
      currentPeriodEnd: new Date("2027-03-20T22:30:00.000Z"),
    });

    expect(await leadFrom(world)).toEqual(
      dialogOf(world.stand, { purchase: "ALREADY_YOURS", until: "2027-03-21" }),
    );
  });

  it("is told the earliest end when several programs cover it", async () => {
    const world = await createHolderStand();

    for (const day of ["2027-03-25", "2027-03-18", "2027-03-29"]) {
      await createSecondCover(ids, world.stand, {
        autoRenew: false,
        currentPeriodEnd: new Date(`${day}T10:00:00.000Z`),
      });
    }

    expect(await leadFrom(world)).toEqual(
      dialogOf(world.stand, { purchase: "ALREADY_YOURS", until: "2027-03-18" }),
    );
  });

  it("is told the earliest end of those that end when another one renews and ends sooner", async () => {
    const world = await createHolderStand();
    const covers: [day: string, autoRenew: boolean][] = [
      ["2027-03-14", true],
      ["2027-03-25", false],
      ["2027-03-18", false],
    ];

    for (const [day, autoRenew] of covers) {
      await createSecondCover(ids, world.stand, {
        autoRenew,
        currentPeriodEnd: new Date(`${day}T10:00:00.000Z`),
      });
    }

    expect(await leadFrom(world)).toEqual(
      dialogOf(world.stand, { purchase: "ALREADY_YOURS", until: "2027-03-18" }),
    );
  });

  it("is told so without a date when every one of several programs renews", async () => {
    const world = await createHolderStand();

    for (const day of ["2027-03-18", "2027-03-25"]) {
      await createSecondCover(ids, world.stand, {
        autoRenew: true,
        currentPeriodEnd: new Date(`${day}T10:00:00.000Z`),
      });
    }

    expect(await leadFrom(world)).toEqual(dialogOf(world.stand, { purchase: "ALREADY_YOURS" }));
  });

  it("is told so when the order is paid, for one period too, and gets no second page", async () => {
    const world = await createHolderStand();
    const opened = await openCheckout(world.stand, world.started);

    payPage(world.stand, opened);
    await tellOrder(world.stand, opened);

    expect(await leadFrom(world)).toEqual(
      dialogOf(world.stand, { purchase: "ALREADY_YOURS", until: "2027-04-07" }),
    );
    expect(world.stand.payment.countCalls("createPurchase")).toBe(1);
    expect(await listPurchases(world.holder.id)).toHaveLength(1);
  });
});

type BankFailure = [name: string, error: Error];

const BANK_FAILURES: BankFailure[] = [
  ["502", new BadGatewayError("monobank refused")],
  ["504", new TimeoutError("monobank did not answer in time")],
  ["503", new ServiceUnavailableError("payments are not configured")],
  ["500", new InternalServerError("a synthetic failure")],
];

describe("an account holder whose page cannot be opened", () => {
  it.each(BANK_FAILURES)("is told that payments are down: %s", async (_name, error) => {
    const world = await createHolderStand();

    world.stand.payment.hooks.beforeCreate = throwing(error);

    expect(await leadFrom(world)).toEqual(dialogOf(world.stand, { purchase: "PAYMENTS_DOWN" }));
  });

  it("is told that it is not for sale when the price was switched off", async () => {
    const world = await createHolderStand();

    await cleanupRaw.price.update({
      where: { id: world.stand.onSale.price.id },
      data: { isActive: false },
    });

    expect(await leadFrom(world)).toEqual(dialogOf(world.stand, { purchase: "NOT_FOR_SALE" }));
  });

  it("is told that a payment is processed when a charge has no outcome", async () => {
    const world = await createHolderStand();

    await createRenewingSubscription(world.stand, { form: "in-grace" });
    await createRenewalRecord(world.stand);

    expect(await leadFrom(world)).toEqual(
      dialogOf(world.stand, { purchase: "PAYMENT_PROCESSING" }),
    );
  });

  it("is told the same after 35 seconds of waiting for a page that another request opens", async () => {
    const world = await createHolderStand();
    const { stand, holder } = world;
    const claim = await createTestPurchase(holder.id, stand.onSale, stand.clock.now());

    stand.hooks.onWait = async () => {
      await cleanupRaw.purchase.update({
        where: { id: claim.id },
        data: { createdAt: stand.clock.now() },
      });
    };

    expect(await leadFrom(world)).toEqual(
      dialogOf(world.stand, { purchase: "PAYMENT_PROCESSING" }),
    );
    expect(new Set(stand.waits)).toEqual(new Set([MS_PER_SECOND]));

    const waitedMs = stand.waits.reduce((sum, ms) => sum + ms, 0);

    expect(waitedMs).toBeGreaterThan(30 * MS_PER_SECOND);
    expect(waitedMs).toBeLessThanOrEqual(LONGEST_WAIT_MS);
    expect(stand.payment.countCalls("createPurchase")).toBe(0);
  });
});

describe("a link that opens no order of the athlete", () => {
  it("leads to one address for an unknown, a malformed, a stranger's and another account's one", async () => {
    const world = await createHolderStand();
    const { stand, holder, started } = world;
    const stranger = await openOrder(stand);
    const other = await createHolder(ids);
    const opened = await openCheckout(stand, started);
    const locations = [
      (await stand.orders.openForAthlete(started.orderId, other.id)).location,
      (await stand.orders.openForAthlete("cjld2cjxh0000qzrmn831i7rn", holder.id)).location,
      (await stand.orders.openForAthlete("../не той", holder.id)).location,
      (await stand.orders.openForAthlete(stranger.order.id, holder.id)).location,
    ];
    const { origin, pathname, searchParams } = new URL(locations[0] ?? "");

    expect(origin + pathname).toBe(`${SITE_URL}/storefront`);
    expect(searchParams.get("purchase")).toBe("LINK_UNKNOWN");
    expect(searchParams.has("program")).toBe(false);
    expect(new Set(locations).size).toBe(1);
    expect(stand.payment.invoices).toEqual([stranger.invoice, opened.invoice]);
    expect(await listPurchases(other.id)).toEqual([]);
  });
});
