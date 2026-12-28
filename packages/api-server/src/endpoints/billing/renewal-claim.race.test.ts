import { afterAll, afterEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  answersOf,
  holdTransaction,
  outcomeOf,
  untilBlockedOrSettled,
} from "../../test/concurrency";
import { holdAthleteLock } from "../../test/lock-waiters";
import { PURCHASE_NOW } from "../../test/purchase-stand";
import {
  createRenewalRecord,
  createSubscriber,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { listPurchases, readSubscription } from "../../test/storefront-fixtures";

import { claimRenewal } from "./renewal-claim";

const LONGEST_WAIT_MS = 4_000;
const WELL_BEFORE_THE_RELEASE_MS = 8_000;
const RELEASED_AFTER_MS = 12_000;

const ids = createBillingFixtureIds();

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const claim = ({ stand: { buyer, onSale } }: Subscriber) =>
  claimRenewal({ userId: buyer.id, productId: onSale.product.id, now: PURCHASE_NOW });

const claimTwiceAtOnce = async (subscriber: Subscriber) => {
  const held = await holdAthleteLock(subscriber.stand.buyer.id);
  const claiming: ReturnType<typeof claim>[] = [];

  try {
    for (let index = 0; index < 2; index += 1) {
      const claimed = claim(subscriber);

      claiming.push(claimed);
      await untilBlockedOrSettled("pg_advisory_xact_lock", claimed);
    }
  } finally {
    await held.commit();
    await Promise.allSettled(claiming);
  }

  return Promise.all(claiming);
};

describe("two claims of one due row at once", () => {
  it("record one charge between them", async () => {
    const subscriber = await createSubscriber(ids);
    const claims = await claimTwiceAtOnce(subscriber);

    expect(claims.map(({ kind }) => kind).sort()).toEqual(["claimed", "not-charged"]);
    expect(
      (await listPurchases(subscriber.stand.buyer.id)).filter(({ kind }) => kind === "RENEWAL"),
    ).toMatchObject([{ stage: "CLAIMED" }]);
  });

  it("send one error between them when the row is held", async () => {
    const subscriber = await createSubscriber(ids);
    const { reports, linesOf } = observeBilling();

    await createRenewalRecord(subscriber.stand, {
      stage: "UNCONFIRMED",
      failureCode: "NO_ANSWER",
    });

    const claims = await claimTwiceAtOnce(subscriber);

    expect(claims.map(({ kind }) => kind)).toEqual(["not-charged", "not-charged"]);
    expect(linesOf("billing.renewal.held")).toHaveLength(1);
    expect(reports).toHaveLength(1);
  });
});

describe("a claim while another session writes", () => {
  it("records nothing when a cancel of the row is committed first", async () => {
    const subscriber = await createSubscriber(ids);
    const { subscription, stand } = subscriber;
    const cancelled = await holdTransaction((tx) =>
      tx.subscription.update({
        where: { id: subscription.id },
        data: { status: "CANCELED", canceledAt: PURCHASE_NOW, cardToken: null },
      }),
    );
    const claiming = claim(subscriber);

    try {
      await untilBlockedOrSettled("app_subscriptions", claiming);
    } finally {
      await cancelled.commit();
      await Promise.allSettled([claiming]);
    }

    expect(await claiming).toEqual({ kind: "not-charged", reason: "NOT_DUE" });
    expect(await listPurchases(stand.buyer.id)).toEqual([subscriber.purchase]);
    expect(await readSubscription(subscription.id)).toMatchObject({
      status: "CANCELED",
      canceledAt: PURCHASE_NOW,
      cardToken: null,
      nextChargeAt: null,
    });
  });

  it("is refused as unavailable after four seconds of a held athlete's lock", async () => {
    const subscriber = await createSubscriber(ids);
    const { subscription, stand } = subscriber;
    const held = await holdAthleteLock(stand.buyer.id);
    const releases: Promise<void>[] = [];
    const timer = setTimeout(() => releases.push(held.commit()), RELEASED_AFTER_MS);
    const startedAt = performance.now();

    try {
      const outcome = await outcomeOf(claim(subscriber));
      const waitedMs = performance.now() - startedAt;

      expect(answersOf([outcome])).toEqual([]);
      expect(outcome).toMatchObject({ code: "SERVICE_UNAVAILABLE", statusCode: 503 });
      expect(waitedMs).toBeGreaterThanOrEqual(LONGEST_WAIT_MS);
      expect(waitedMs).toBeLessThan(WELL_BEFORE_THE_RELEASE_MS);
    } finally {
      clearTimeout(timer);
      await Promise.all([...releases, held.commit()]);
    }

    expect(await listPurchases(stand.buyer.id)).toEqual([subscriber.purchase]);
    expect(await readSubscription(subscription.id)).toEqual(subscription);
  });
});
