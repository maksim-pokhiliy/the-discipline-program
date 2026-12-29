import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { errorEventsOf, runOf } from "../../test/billing-run-fixtures";
import { createInvoicedPurchase } from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  PURCHASE_NOW,
} from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";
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

const EDGES = [
  {
    when: "a millisecond before its day is over",
    pastMs: MS_PER_DAY - 1,
    left: { stage: "OPEN", failureCode: null },
    errors: [],
  },
  {
    when: "exactly a day past its end",
    pastMs: MS_PER_DAY,
    left: { stage: "UNCONFIRMED", failureCode: "NO_END" },
    errors: ["billing.purchase.page_without_end"],
  },
];

describe("a page that nobody paid", () => {
  it.each(EDGES)("is $left.stage $when", async ({ pastMs, left, errors }) => {
    const stand = await createPurchaseStand(ids);
    const expiresAt = after(PURCHASE_NOW, -pastMs);
    const { purchase } = await createInvoicedPurchase(stand, {
      createdAt: after(expiresAt, -MS_PER_HOUR),
      expiresAt,
    });

    expect((await runOf(stand)).questions).toMatchObject({ done: 1 });
    expect(await readPurchase(purchase.id)).toMatchObject(left);
    expect(errorEventsOf(observers)).toEqual(errors);
  });
});
