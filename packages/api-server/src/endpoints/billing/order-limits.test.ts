import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { outcomeOf } from "../../test/concurrency";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createOrderStand,
  listOrdersFor,
  newEmail,
  type OrderStand,
} from "../../test/order-fixtures";
import { orderDataOf, requestOf } from "../../test/order-flows";
import { MS_PER_MINUTE, MS_PER_SECOND } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

type Crowd = { count: number; ageMs: number; email?: string };

const addOrders = async (stand: OrderStand, { count, ageMs, email }: Crowd): Promise<void> => {
  await cleanupRaw.purchaseOrder.createMany({
    data: Array.from({ length: count }, () => ({
      ...orderDataOf(stand),
      email: email ?? newEmail(),
      createdAt: after(stand.clock.now(), -ageMs),
    })),
  });
};

describe("the starts of everybody within a minute", () => {
  it("are 60 at most: the next is refused until the minute is over, and nothing is done for it", async () => {
    const stand = await createOrderStand(ids);

    await addOrders(stand, { count: 60, ageMs: 30 * MS_PER_SECOND });

    const refused = await outcomeOf(stand.orders.start(requestOf(stand)));

    expect(refused).toMatchObject({
      kind: "refused",
      statusCode: 429,
      code: "TOO_MANY_REQUESTS",
      details: { retryAfter: expect.any(Number) },
    });

    const { retryAfter } = refused.kind === "refused" ? (refused.details ?? {}) : {};

    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(60);
    expect(await listOrdersFor(stand)).toHaveLength(60);
    expect(stand.payment.calls).toEqual([]);

    stand.clock.advance(MS_PER_MINUTE);

    expect(await stand.orders.start(requestOf(stand))).toMatchObject({ outcome: "PAGE" });
  });

  it("let the sixtieth through", async () => {
    const stand = await createOrderStand(ids);

    await addOrders(stand, { count: 59, ageMs: 30 * MS_PER_SECOND });

    expect(await stand.orders.start(requestOf(stand))).toMatchObject({ outcome: "PAGE" });
  });
});

describe("the starts for one address within an hour", () => {
  it("are not counted against it, so nobody can be kept from buying by his address", async () => {
    const stand = await createOrderStand(ids);
    const email = newEmail();

    await addOrders(stand, { count: 12, ageMs: 10 * MS_PER_MINUTE, email });

    expect(await stand.orders.start(requestOf(stand, { email }))).toMatchObject({
      outcome: "PAGE",
    });
  });
});
