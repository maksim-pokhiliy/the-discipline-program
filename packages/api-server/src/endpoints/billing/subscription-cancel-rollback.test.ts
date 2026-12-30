import { type PlanEnrollment, type TrainingPlan } from "@prisma/client";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ServiceUnavailableError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import { listOwedKinds } from "../../test/owed-email-reads";
import {
  createSecondCover,
  createSubscriber,
  type SecondCover,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { createPlanOnSale, readSubscription } from "../../test/storefront-fixtures";

import { readEnrolledPlans } from "./own-subscriptions";
import { createBillingSubscriptionApi } from "./subscription";

vi.mock("./own-subscriptions", { spy: true });

const READ_FAILURE = new ServiceUnavailableError("synthetic failure of the enrolled plans");

const ids = createBillingFixtureIds();

type Covered = {
  subscriber: Subscriber;
  cover: SecondCover;
  shared: TrainingPlan;
  own: TrainingPlan;
};

const createCovered = async (): Promise<Covered> => {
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

  return { subscriber, cover, shared, own };
};

const cancel = ({ stand, subscription }: Subscriber) =>
  createBillingSubscriptionApi({ now: stand.clock.now }).cancel(stand.buyer.id, subscription.id);

const readEnrollments = (athleteId: string): Promise<PlanEnrollment[]> =>
  cleanupRaw.planEnrollment.findMany({ where: { athleteId }, orderBy: { id: "asc" } });

const readStored = async ({ stand, subscription }: Subscriber) => ({
  subscription: await readSubscription(subscription.id),
  enrollments: await readEnrollments(stand.buyer.id),
  emails: await listOwedKinds(stand.buyer.id),
});

const coversByPlan = async ({ stand }: Subscriber): Promise<Record<string, string | null>> =>
  Object.fromEntries(
    (await readEnrollments(stand.buyer.id)).map(({ planId, subscriptionId }) => [
      planId,
      subscriptionId,
    ]),
  );

beforeEach(() => {
  vi.mocked(readEnrolledPlans).mockRejectedValue(READ_FAILURE);
});

afterEach(() => {
  vi.mocked(readEnrolledPlans).mockReset();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

describe("a cancel whose answer cannot read the enrolled plans", () => {
  it("is refused and leaves the subscription, the enrollments and the emails as they were", async () => {
    const { subscriber, shared, own } = await createCovered();
    const { id } = subscriber.subscription;
    const before = await readStored(subscriber);

    expect(before).toMatchObject({
      subscription: {
        status: "ACTIVE",
        autoRenew: true,
        canceledAt: null,
        cardToken: expect.any(String),
      },
      emails: [],
    });
    expect(await coversByPlan(subscriber)).toEqual({ [shared.id]: id, [own.id]: id });

    await expect(cancel(subscriber)).rejects.toBe(READ_FAILURE);

    expect(await readStored(subscriber)).toEqual(before);
  });

  it("succeeds once the plans can be read again, and answers them", async () => {
    const { subscriber, cover, shared, own } = await createCovered();
    const { id } = subscriber.subscription;

    await expect(cancel(subscriber)).rejects.toBe(READ_FAILURE);
    vi.mocked(readEnrolledPlans).mockReset();

    expect(await cancel(subscriber)).toMatchObject({
      id,
      status: "CANCELED",
      canceledAt: subscriber.stand.clock.now(),
      enrolledPlanIds: [own.id],
    });
    expect(await readStored(subscriber)).toMatchObject({
      subscription: { status: "CANCELED", cardToken: null },
      emails: ["CANCELED"],
    });
    expect(await coversByPlan(subscriber)).toEqual({
      [shared.id]: cover.subscription.id,
      [own.id]: id,
    });
  });
});
