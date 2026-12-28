import { afterAll, describe, expect, it } from "vitest";

import { prisma } from "../../db/client";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type Outcome, outcomeOf } from "../../test/concurrency";
import { payInvoice } from "../../test/fake-payment";
import { holdAthleteLock, untilAllWait } from "../../test/lock-waiters";
import {
  createInvoicedPurchase,
  listLiveEnrollments,
  listTransactions,
  PAID_AT,
} from "../../test/payment-fixtures";
import { createPurchaseStand, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { createProductOnSale, listPurchases, readPurchase } from "../../test/storefront-fixtures";

const LONGEST_WAIT_OF_A_START_MS = 4_000;
const WELL_BEFORE_THE_RELEASE_MS = 8_000;
const RELEASED_AFTER_MS = 12_000;
const CONNECTIONS_ASKED = 20;
const UNAVAILABLE = { kind: "refused", code: "SERVICE_UNAVAILABLE", statusCode: 503 };

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const start = ({ api, buyer, onSale }: PurchaseStand) =>
  outcomeOf(api.start(buyer.id, { priceId: onSale.price.id, autoRenew: false }));

const createStandAt = async (amountCents: number): Promise<PurchaseStand> =>
  createPurchaseStand(ids, await createProductOnSale(ids, { price: { amountCents } }));

const startWhileTheLockIsHeld = async (
  stand: PurchaseStand,
): Promise<{ outcome: Outcome<unknown>; waitedMs: number }> => {
  const held = await holdAthleteLock(stand.buyer.id);
  const releases: Promise<void>[] = [];
  const timer = setTimeout(() => releases.push(held.commit()), RELEASED_AFTER_MS);
  const startedAt = performance.now();

  try {
    const outcome = await start(stand);

    return { outcome, waitedMs: performance.now() - startedAt };
  } finally {
    clearTimeout(timer);
    await Promise.all([...releases, held.commit()]);
  }
};

const readLockTimeouts = async (): Promise<string[]> => {
  const answers = await Promise.all(
    Array.from(
      { length: CONNECTIONS_ASKED },
      () =>
        prisma.$queryRaw<{ lockTimeout: string }[]>`
          SELECT current_setting('lock_timeout') AS "lockTimeout" FROM pg_sleep(0.05)`,
    ),
  );

  return answers.flat().map(({ lockTimeout }) => lockTimeout);
};

const FORMS: [name: string, amountCents: number][] = [
  ["a priced start", 120_000],
  ["a free start", 0],
];

describe("a start while another session holds the athlete's lock", () => {
  it.each(FORMS)("is answered as unavailable after four seconds: %s", async (_name, amount) => {
    const stand = await createStandAt(amount);
    const { outcome, waitedMs } = await startWhileTheLockIsHeld(stand);

    expect(outcome).toMatchObject(UNAVAILABLE);
    expect(waitedMs).toBeLessThan(WELL_BEFORE_THE_RELEASE_MS);
    expect(waitedMs).toBeGreaterThanOrEqual(LONGEST_WAIT_OF_A_START_MS);
    expect(await listPurchases(stand.buyer.id)).toEqual([]);
    expect(stand.payment.calls).toEqual([]);
  });

  it("is cut while a paid message still waits, which is applied when the lock is given back", async () => {
    const stand = await createPurchaseStand(ids);
    const free = {
      ...stand,
      onSale: await createProductOnSale(ids, { price: { amountCents: 0 } }),
    };
    const { purchase, invoice } = await createInvoicedPurchase(stand);

    payInvoice(invoice, PAID_AT);
    stand.clock.set(new Date(PAID_AT.getTime() + MS_PER_MINUTE));

    const held = await holdAthleteLock(stand.buyer.id);
    const receiving = stand.webhook.receive(stand.payment.tell(invoice));
    const starting = start(free);

    try {
      await untilAllWait([receiving, starting], "pg_advisory_xact_lock");
      expect(await starting).toMatchObject(UNAVAILABLE);
    } finally {
      await held.commit();
      await Promise.allSettled([receiving, starting]);
    }

    await receiving;

    expect(await readPurchase(purchase.id)).toMatchObject({
      stage: "PAID",
      deliveredAt: expect.any(Date),
    });
    expect(await listTransactions(stand.buyer.id)).toHaveLength(1);
    expect(await listLiveEnrollments(stand.buyer.id)).toHaveLength(1);
  });
});

describe("the limit of the wait for the athlete's lock", () => {
  it("stays on no connection after a message, a free start and a priced start", async () => {
    const stand = await createPurchaseStand(ids);
    const { invoice } = await createInvoicedPurchase(stand);

    payInvoice(invoice, PAID_AT);
    stand.clock.set(new Date(PAID_AT.getTime() + MS_PER_MINUTE));
    await stand.webhook.receive(stand.payment.tell(invoice));

    for (const [, amountCents] of FORMS) {
      expect(await start(await createStandAt(amountCents))).toMatchObject({ kind: "answered" });
    }

    expect(new Set(await readLockTimeouts())).toEqual(new Set(["0"]));
  });
});
