import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { holdTransaction, outcomeOf } from "../../test/concurrency";
import { untilAllWait } from "../../test/lock-waiters";
import {
  cleanupOrderFixtures,
  createOrderStand,
  listOrdersFor,
  newEmail,
} from "../../test/order-fixtures";
import { orderDataOf, requestOf } from "../../test/order-flows";
import { MS_PER_DAY, MS_PER_SECOND } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

const STARTS_LOCK = "billing-order-starts";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

describe("a start beside the one that takes the last place of the minute", () => {
  it("waits for it and is refused, and the bank is not asked for a page", async () => {
    const stand = await createOrderStand(ids);

    stand.clock.advance(400 * MS_PER_DAY);

    const data = Array.from({ length: 60 }, () => ({
      ...orderDataOf(stand),
      email: newEmail(),
      createdAt: after(stand.clock.now(), -30 * MS_PER_SECOND),
    }));
    const sixty = await holdTransaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${STARTS_LOCK}))`;
      await tx.purchaseOrder.createMany({ data });
    });
    const start = outcomeOf(stand.orders.start(requestOf(stand)));

    try {
      await untilAllWait([start], STARTS_LOCK);
    } finally {
      await sixty.commit();
    }

    expect(await start).toMatchObject({ kind: "refused", statusCode: 429 });
    expect(await listOrdersFor(stand)).toHaveLength(60);
    expect(stand.payment.countCalls("createPurchase")).toBe(0);
  });
});
