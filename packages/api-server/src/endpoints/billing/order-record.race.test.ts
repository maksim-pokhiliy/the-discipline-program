import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { outcomeOf, refusalCodesOf } from "../../test/concurrency";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createOrderStand,
  listOrdersFor,
  newEmail,
} from "../../test/order-fixtures";
import { orderDataOf, requestOf } from "../../test/order-flows";
import { MS_PER_DAY, MS_PER_SECOND } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

describe("a burst of starts with one place left in the minute", () => {
  it("lets one through, and the bank is asked for one page", async () => {
    const stand = await createOrderStand(ids);

    stand.clock.advance(400 * MS_PER_DAY);

    const createdAt = after(stand.clock.now(), -30 * MS_PER_SECOND);

    await cleanupRaw.purchaseOrder.createMany({
      data: Array.from({ length: 59 }, () => ({
        ...orderDataOf(stand),
        email: newEmail(),
        createdAt,
      })),
    });

    const outcomes = await Promise.all(
      Array.from({ length: 5 }, () => outcomeOf(stand.orders.start(requestOf(stand)))),
    );

    expect(refusalCodesOf(outcomes)).toEqual(Array(4).fill("TOO_MANY_REQUESTS"));
    expect(await listOrdersFor(stand)).toHaveLength(60);
    expect(stand.payment.countCalls("createPurchase")).toBe(1);
  });
});
