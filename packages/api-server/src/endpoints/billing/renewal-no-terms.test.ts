import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling, textOf } from "../../test/billing-observers";
import {
  countCharges,
  errorEventsOf,
  isOpenAt,
  listRenewals,
  payCharges,
  readRow,
  runHourly,
  runOf,
  withoutPause,
} from "../../test/billing-run-fixtures";
import { CARD_TOKEN } from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_DAY, type PurchaseStand } from "../../test/purchase-stand";
import { after, createSubscriber, PERIOD_END, REPEAT_MS } from "../../test/renewal-fixtures";
import { createPaidSubscription } from "../../test/storefront-fixtures";

import { encryptCardToken } from "./card-token-cipher";

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createWithoutPurchase = async (): Promise<PurchaseStand> => {
  const stand = await createPurchaseStand(ids);

  await createPaidSubscription(stand.buyer.id, stand.onSale, {
    autoRenew: true,
    cardToken: encryptCardToken(CARD_TOKEN, stand.buyer.id),
    currentPeriodStart: after(PERIOD_END, -MS_PER_DAY),
    currentPeriodEnd: PERIOD_END,
  });

  return stand;
};

const createWithOneOffPurchase = async (): Promise<PurchaseStand> =>
  (
    await createSubscriber(ids, {
      purchase: { autoRenew: false },
      subscription: { autoRenew: true },
    })
  ).stand;

describe("a due row whose sold terms nobody holds", () => {
  it.each([
    ["no purchase at all", createWithoutPurchase],
    ["a one-off purchase only", createWithOneOffPurchase],
  ])("is held for a person and told of once a day: %s", async (_name, create) => {
    const stand = await create();
    const before = await readRow(stand);

    payCharges(stand);
    await runOf(stand);

    const row = await readRow(stand);

    expect(row.nextChargeAt).toEqual(after(PERIOD_END, REPEAT_MS));
    expect(withoutPause(row)).toEqual(withoutPause(before));
    expect(isOpenAt(row, stand.clock.now())).toBe(true);
    expect(errorEventsOf(observers)).toEqual(["billing.renewal.held"]);

    const told = textOf(observers.linesOf("billing.renewal.held"));

    expect([row.id, row.userId].some((id) => told.includes(id))).toBe(true);

    await runHourly(stand, 23);
    expect(errorEventsOf(observers)).toHaveLength(1);

    await runHourly(stand, 1);
    expect(errorEventsOf(observers)).toEqual(["billing.renewal.held", "billing.renewal.held"]);
    expect(countCharges(stand)).toBe(0);
    expect(await listRenewals(stand)).toEqual([]);
  });
});
