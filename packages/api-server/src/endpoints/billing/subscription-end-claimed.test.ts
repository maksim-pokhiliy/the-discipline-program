import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { untilBlockedOrSettled } from "../../test/concurrency";
import { holdAthleteLock } from "../../test/lock-waiters";
import { MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";
import { after, createRenewalRecord, createSubscriber } from "../../test/renewal-fixtures";
import { readSubscription } from "../../test/storefront-fixtures";

import { endDueSubscriptions } from "./subscription-end";

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

describe("a charge claimed after the list of ends was read", () => {
  it("keeps its row from ending", async () => {
    const { stand, subscription } = await createSubscriber(ids, {
      form: "in-grace",
      subscription: { graceEndsAt: after(PURCHASE_NOW, -MS_PER_HOUR) },
    });
    const held = await holdAthleteLock(stand.buyer.id);
    const ending = endDueSubscriptions(PURCHASE_NOW);

    try {
      await untilBlockedOrSettled("pg_advisory_xact_lock", ending);
      await createRenewalRecord(stand);
    } finally {
      await held.commit();
      await Promise.allSettled([ending]);
    }

    expect(await ending).toBe(0);
    expect(await readSubscription(subscription.id)).toEqual(subscription);
  });
});
