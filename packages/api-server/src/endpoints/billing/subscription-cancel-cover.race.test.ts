import { afterAll, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { outcomeOf, untilBlockedOrSettled } from "../../test/concurrency";
import { cleanupRaw } from "../../test/helpers";
import { holdAthleteLock } from "../../test/lock-waiters";
import {
  MS_PER_DAY,
  MS_PER_HOUR,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import {
  after,
  createSecondCover,
  createSubscriber,
  type RowForm,
} from "../../test/renewal-fixtures";
import { readSubscription } from "../../test/storefront-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const LONGEST_WAIT_MS = 4_000;
const WELL_BEFORE_THE_RELEASE_MS = 8_000;
const RELEASED_AFTER_MS = 12_000;
const IN_ITS_GRACE = {
  status: "PAST_DUE",
  autoRenew: true,
  currentPeriodEnd: after(PURCHASE_NOW, -MS_PER_HOUR),
  graceEndsAt: after(PURCHASE_NOW, MS_PER_DAY),
} as const;
const RENEWING = { autoRenew: true } as const;

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const cancel = ({ clock, buyer }: PurchaseStand, subscriptionId: string) =>
  outcomeOf(createBillingSubscriptionApi({ now: clock.now }).cancel(buyer.id, subscriptionId));

const readCoverOf = async (athleteId: string): Promise<string | null> => {
  const { subscriptionId } = await cleanupRaw.planEnrollment.findFirstOrThrow({
    where: { athleteId, deletedAt: null },
  });

  return subscriptionId;
};

const ORDERS: [
  name: string,
  form: RowForm,
  cover: Parameters<typeof createSecondCover>[2],
  isRowFirst: boolean,
][] = [
  ["both in their grace, the one with the enrollment first", "in-grace", IN_ITS_GRACE, true],
  ["both in their period, the one with the enrollment first", "running", RENEWING, true],
  ["both in their period, the other one first", "running", RENEWING, false],
];

describe("two cancels at once of two subscriptions over one plan", () => {
  it.each(ORDERS)(
    "leave the enrollment on the one that closes last: %s",
    async (_name, form, coverRow, isRowFirst) => {
      const { stand, subscription } = await createSubscriber(ids, { form });
      const cover = await createSecondCover(ids, stand, coverRow);
      const inOrder = isRowFirst
        ? [subscription.id, cover.subscription.id]
        : [cover.subscription.id, subscription.id];
      const held = await holdAthleteLock(stand.buyer.id);
      const cancelling: ReturnType<typeof cancel>[] = [];

      try {
        for (const id of inOrder) {
          const cancelled = cancel(stand, id);

          cancelling.push(cancelled);
          await untilBlockedOrSettled("pg_advisory_xact_lock", cancelled);
        }
      } finally {
        await held.commit();
        await Promise.allSettled(cancelling);
      }

      expect(await readCoverOf(stand.buyer.id)).toBe(cover.subscription.id);
      expect(await Promise.all(cancelling)).toMatchObject([
        { kind: "answered" },
        { kind: "answered" },
      ]);
    },
  );
});

describe("a cancel that needs the athlete's lock while another session holds it", () => {
  it("is answered as unavailable after four seconds and changes nothing", async () => {
    const { stand, subscription, enrollments } = await createSubscriber(ids, { form: "running" });
    const cover = await createSecondCover(ids, stand, RENEWING);
    const held = await holdAthleteLock(stand.buyer.id);
    const releases: Promise<void>[] = [];
    const timer = setTimeout(() => releases.push(held.commit()), RELEASED_AFTER_MS);
    const startedAt = performance.now();

    try {
      expect(await cancel(stand, subscription.id)).toMatchObject({
        kind: "refused",
        code: "SERVICE_UNAVAILABLE",
        statusCode: 503,
      });

      const waitedMs = performance.now() - startedAt;

      expect(waitedMs).toBeGreaterThanOrEqual(LONGEST_WAIT_MS);
      expect(waitedMs).toBeLessThan(WELL_BEFORE_THE_RELEASE_MS);
    } finally {
      clearTimeout(timer);
      await Promise.all([...releases, held.commit()]);
    }

    expect(await readSubscription(subscription.id)).toEqual(subscription);
    expect(await readSubscription(cover.subscription.id)).toEqual(cover.subscription);
    expect(
      await cleanupRaw.planEnrollment.findMany({ where: { id: enrollments[0]?.id ?? "" } }),
    ).toEqual(enrollments);
  });
});
