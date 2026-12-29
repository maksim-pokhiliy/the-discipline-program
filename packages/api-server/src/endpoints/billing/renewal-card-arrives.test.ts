import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  errorEventsOf,
  listRenewals,
  payCharges,
  readRow,
  runHourly,
  runOf,
  UNREADABLE_ANSWER,
} from "../../test/billing-run-fixtures";
import { cleanupRaw } from "../../test/helpers";
import { CARD_TOKEN } from "../../test/payment-fixtures";
import { createSubscriber } from "../../test/renewal-fixtures";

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

describe("a card that arrives while the invoice of the card cannot be read", () => {
  it("is charged in the next run and not a day later", async () => {
    const { stand, subscription } = await createSubscriber(ids, {
      subscription: { cardToken: null },
    });
    const unreadable = await UNREADABLE_ANSWER[1]();

    payCharges(stand);
    stand.payment.hooks.beforeFetch = async (_invoice, index) => {
      if (index === 0) {
        await cleanupRaw.subscription.update({
          where: { id: subscription.id },
          data: { cardToken: encryptCardToken(CARD_TOKEN, stand.buyer.id) },
        });

        throw unreadable;
      }
    };

    expect((await runOf(stand)).charges).toMatchObject({ notCharged: 1 });
    expect(await readRow(stand)).toMatchObject({ nextChargeAt: null });
    expect(errorEventsOf(observers)).toEqual([]);

    await runHourly(stand, 1);

    expect(countCharges(stand)).toBe(1);
    expect(await listRenewals(stand)).toMatchObject([{ stage: "PAID" }]);
  });
});
