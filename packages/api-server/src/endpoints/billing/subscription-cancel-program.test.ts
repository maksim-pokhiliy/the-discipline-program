import { afterAll, describe, expect, it } from "vitest";

import { SubscriptionClosedReason } from "@repo/contracts/billing/subscription";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { createSecondCover, createSubscriber, type Subscriber } from "../../test/renewal-fixtures";
import { createPlanOnSale } from "../../test/storefront-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const apiOf = ({ stand }: Subscriber) => createBillingSubscriptionApi({ now: stand.clock.now });

const cancel = (subscriber: Subscriber) =>
  apiOf(subscriber).cancel(subscriber.stand.buyer.id, subscriber.subscription.id);

describe("the answer to a cancel, about the program", () => {
  it.each([
    ["the plan and no reason while the access lasts", "running", true, null],
    [
      "the plan and the cancel as the reason when it closes at once",
      "in-grace",
      false,
      SubscriptionClosedReason.CANCELED,
    ],
  ] as const)("tells %s", async (_name, form, isAccessOpen, closedReason) => {
    const subscriber = await createSubscriber(ids, { form });

    expect(await cancel(subscriber)).toMatchObject({
      isAccessOpen,
      closedReason,
      enrolledPlanIds: [subscriber.enrollments[0]?.planId],
    });
  });

  it("no longer holds a plan that the cancel moved to another subscription", async () => {
    const shared = await createPlanOnSale(ids);
    const own = await createPlanOnSale(ids);
    const subscriber = await createSubscriber(ids, {
      form: "running",
      onSale: { plans: [shared, own] },
    });
    const cover = await createSecondCover(
      ids,
      subscriber.stand,
      { autoRenew: true },
      { plans: [shared] },
    );

    const canceled = await cancel(subscriber);
    const { subscriptions } = await apiOf(subscriber).list(subscriber.stand.buyer.id);

    expect(canceled.enrolledPlanIds).toEqual([own.id]);
    expect(
      Object.fromEntries(subscriptions.map(({ id, enrolledPlanIds }) => [id, enrolledPlanIds])),
    ).toEqual({ [canceled.id]: [own.id], [cover.subscription.id]: [shared.id] });
  });
});
