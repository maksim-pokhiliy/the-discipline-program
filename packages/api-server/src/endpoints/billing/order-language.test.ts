import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "../../db/client";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { lostConnection } from "../../test/lost-connection";
import {
  cleanupOrderFixtures,
  createHolder,
  createOrderStand,
  type OrderStand,
  readOrder,
} from "../../test/order-fixtures";
import { openOrder, PLATFORM_URL, startAsHolder } from "../../test/order-flows";

const LINE = "billing.order.language_unread";
const READS = [
  "findUnique",
  "findUniqueOrThrow",
  "findFirst",
  "findFirstOrThrow",
  "findMany",
] as const;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const startIn = async (stand: OrderStand, locale: string) =>
  startAsHolder(stand, await createHolder(ids), { locale });

describe("the address of the sign-in that a start answers", () => {
  it.each([
    ["uk", "uk"],
    ["en", "en"],
    ["pl", "en"],
  ])("names the language of the letters for an order in %s: %s", async (locale, language) => {
    const { orderId, signInUrl } = await startIn(await createOrderStand(ids), locale);

    expect(signInUrl).toBe(`${PLATFORM_URL}/athlete/checkout/${orderId}?lang=${language}`);
  });
});

describe("the language of an order", () => {
  it.each(["uk", "en"])("is read by the order's id: %s", async (locale) => {
    const stand = await createOrderStand(ids);
    const { orderId } = await startIn(stand, locale);

    expect(await stand.orders.readLanguage(orderId)).toBe(locale);
  });

  it("is English for an order in a language that the letters have no words for", async () => {
    const stand = await createOrderStand(ids);
    const { orderId } = await startIn(stand, "pl");

    expect(await readOrder(orderId)).toMatchObject({ locale: "pl" });
    expect(await stand.orders.readLanguage(orderId)).toBe("en");
  });

  it("is read also for an order whose page a stranger pays", async () => {
    const stand = await createOrderStand(ids);
    const { order } = await openOrder(stand, { locale: "uk" });

    expect(await stand.orders.readLanguage(order.id)).toBe("uk");
  });

  it("is nothing for an order that does not exist, and that is no fault", async () => {
    const stand = await createOrderStand(ids);

    expect(await stand.orders.readLanguage("no-such-order")).toBeNull();
    expect(observers.lines).toEqual([]);
  });

  it("is nothing when the database does not answer, and the log says so once", async () => {
    const stand = await createOrderStand(ids);
    const { orderId } = await startIn(stand, "uk");

    observers.lines.splice(0);

    for (const read of READS) {
      vi.spyOn(prisma.purchaseOrder, read).mockRejectedValue(lostConnection());
    }

    expect(await stand.orders.readLanguage(orderId)).toBeNull();
    expect(observers.lines).toEqual([
      { level: "warn", message: LINE, data: { orderId, code: expect.any(String) } },
    ]);
  });
});
