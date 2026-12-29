import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { MS_PER_DAY, MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";
import {
  after,
  createRenewalRecord,
  createRenewingSubscription,
  createSubscriber,
  type RenewingOptions,
} from "../../test/renewal-fixtures";
import { createProductOnSale, readSubscription } from "../../test/storefront-fixtures";

import { endDueSubscriptions } from "./subscription-end";

const PAST_ITS_GRACE: RenewingOptions = {
  form: "in-grace",
  subscription: { graceEndsAt: after(PURCHASE_NOW, -MS_PER_HOUR) },
};

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

describe("several charges without an outcome", () => {
  it("hold back their own rows and neither the rest nor the athlete's other product", async () => {
    const [first, second, free] = [
      await createSubscriber(ids, PAST_ITS_GRACE),
      await createSubscriber(ids, PAST_ITS_GRACE),
      await createSubscriber(ids, PAST_ITS_GRACE),
    ];
    const { subscription: other } = await createRenewingSubscription(
      { ...first.stand, onSale: await createProductOnSale(ids) },
      PAST_ITS_GRACE,
    );

    await createRenewalRecord(first.stand, { ageMs: MS_PER_DAY });
    await createRenewalRecord(second.stand, { ageMs: MS_PER_DAY });

    expect(await endDueSubscriptions(PURCHASE_NOW)).toBe(2);
    expect(await readSubscription(first.subscription.id)).toEqual(first.subscription);
    expect(await readSubscription(second.subscription.id)).toEqual(second.subscription);
    expect(await readSubscription(free.subscription.id)).toMatchObject({ status: "EXPIRED" });
    expect(await readSubscription(other.id)).toMatchObject({ status: "EXPIRED" });
  });
});
