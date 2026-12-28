import { afterAll, describe, expect, it } from "vitest";

import { prisma } from "../../db/client";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { holdTransaction, outcomeOf } from "../../test/concurrency";
import { createPurchaseStand, MS_PER_SECOND, type PurchaseStand } from "../../test/purchase-stand";
import {
  createProductOnSale,
  createTestPurchase,
  listPurchases,
} from "../../test/storefront-fixtures";

import { settlePayment } from "./payment-settlement";
import { recoverUnappliedPurchases } from "./purchase-recovery";
import { createBillingSubscriptionApi } from "./subscription";

const LONGEST_ANSWER_MS = 7 * MS_PER_SECOND;
const MS_PER_MINUTE = 60 * MS_PER_SECOND;
const TEST_TIMEOUT_MS = 20 * MS_PER_SECOND;
const CONNECTIONS_TO_ASK = 20;
const REFUSED_BY_POSTGRES = "synthetic\u0000id";

const ids = createBillingFixtureIds();

afterAll(async () => {
  await cleanupBillingFixtures(ids);
});

const start = ({ api, buyer }: PurchaseStand, priceId: string) =>
  outcomeOf(api.start(buyer.id, { priceId, autoRenew: false }));

const readLockTimeouts = async (): Promise<string[]> => {
  const answers = await Promise.all(
    Array.from(
      { length: CONNECTIONS_TO_ASK },
      () => prisma.$queryRaw<{ lock_timeout: string }[]>`SHOW lock_timeout`,
    ),
  );

  return [...new Set(answers.flatMap((rows) => rows.map((row) => row.lock_timeout)))];
};

describe("a start that waits for the athlete's lock", () => {
  it.each([
    ["of a priced product", 120_000],
    ["of a free product", 0],
  ])(
    "%s is answered as unavailable while the lock is held on",
    async (_name, amountCents) => {
      const onSale = await createProductOnSale(ids, { price: { amountCents } });
      const stand = await createPurchaseStand(ids, onSale);
      const { buyer } = stand;
      const held = await holdTransaction(
        (tx) =>
          tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`billing-purchase:${buyer.id}`}))`,
      );
      const starting = start(stand, onSale.price.id);
      const tooLate = new Promise((resolve) => {
        setTimeout(resolve, LONGEST_ANSWER_MS, "still waiting");
      });

      try {
        expect(await Promise.race([starting, tooLate])).toMatchObject({
          kind: "refused",
          code: "SERVICE_UNAVAILABLE",
          statusCode: 503,
        });
      } finally {
        await held.commit();
        await starting;
      }

      expect(await listPurchases(buyer.id)).toEqual([]);
      expect(await readLockTimeouts()).toEqual(["0"]);
      expect(await start(stand, onSale.price.id)).toMatchObject({ kind: "answered" });
    },
    TEST_TIMEOUT_MS,
  );
});

describe("a start that waits for a row inside its transaction", () => {
  it(
    "is answered as unavailable when the wait is cut",
    async () => {
      const stand = await createPurchaseStand(ids);
      const { buyer, clock, onSale } = stand;
      const abandoned = await createTestPurchase(
        buyer.id,
        onSale,
        new Date(clock.now().getTime() - MS_PER_MINUTE),
      );
      const held = await holdTransaction(
        (tx) => tx.$executeRaw`SELECT 1 FROM app_purchases WHERE id = ${abandoned.id} FOR UPDATE`,
      );

      try {
        expect(await start(stand, onSale.price.id)).toMatchObject({
          kind: "refused",
          code: "SERVICE_UNAVAILABLE",
          statusCode: 503,
        });
      } finally {
        await held.commit();
      }

      expect(await start(stand, onSale.price.id)).toMatchObject({ kind: "answered" });
    },
    TEST_TIMEOUT_MS,
  );
});

describe("a read that Postgres refuses", () => {
  const READS: [name: string, read: (stand: PurchaseStand) => Promise<unknown>][] = [
    [
      "of a price",
      ({ api, buyer }) => api.start(buyer.id, { priceId: REFUSED_BY_POSTGRES, autoRenew: false }),
    ],
    [
      "of a purchase to settle",
      ({ payment, clock }) =>
        settlePayment(
          { payment: payment.port, now: clock.now },
          {
            purchaseId: REFUSED_BY_POSTGRES,
            providerRef: "test-invoice",
            toldStatus: null,
            toldReturnedCents: 0,
          },
        ),
    ],
    [
      "of the purchases of an athlete",
      ({ payment, clock, onSale }) =>
        recoverUnappliedPurchases(
          { payment: payment.port, now: clock.now },
          REFUSED_BY_POSTGRES,
          onSale.product.id,
        ),
    ],
    ["of his subscriptions", () => createBillingSubscriptionApi().list(REFUSED_BY_POSTGRES)],
  ];

  it.each(READS)("%s ends in our own error", async (_name, read) => {
    const stand = await createPurchaseStand(ids);

    expect(await outcomeOf(read(stand))).toMatchObject({
      kind: "refused",
      statusCode: 500,
      message: expect.stringContaining("Database operation failed"),
    });
  });
});
