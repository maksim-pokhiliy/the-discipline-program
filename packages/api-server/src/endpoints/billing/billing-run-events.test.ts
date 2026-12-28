import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BadGatewayError } from "@repo/errors";

import { TEST_MERCHANT_TOKEN } from "../../infrastructure/payment/__fixtures__/monobank-fixtures";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling, textOf } from "../../test/billing-observers";
import { listRenewals, runOf } from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { CARD_TOKEN, storedCardOf } from "../../test/payment-fixtures";
import { type PurchaseStand } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import {
  createSubscriber,
  type RenewingOptions,
  type Subscriber,
} from "../../test/renewal-fixtures";

const SECRET_REASON = `card ${CARD_TOKEN}, merchant ${TEST_MERCHANT_TOKEN}`;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const payWithCard = ({ payment, clock, buyer }: PurchaseStand): void => {
  payment.hooks.onCharge = async (invoice) =>
    payInvoice(invoice, clock.now(), storedCardOf(buyer.id));
};

const refuseRow = async ({ subscription }: Subscriber): Promise<() => Promise<void>> =>
  (await refuseWrites({ table: "app_subscriptions", column: "id", value: subscription.id })).allow;

const loseReads = ({ payment }: PurchaseStand): void => {
  payment.hooks.beforeFetch = async () => {
    throw new BadGatewayError(SECRET_REASON);
  };
};

const chargeIdOf = async (stand: PurchaseStand): Promise<string | undefined> =>
  (await listRenewals(stand))[0]?.id;

type EventCase = {
  event: string;
  level: "info" | "warn" | "error";
  row?: RenewingOptions;
  arrange: (subscriber: Subscriber) => Promise<(() => Promise<void>) | void>;
  dataOf: (subscriber: Subscriber) => Promise<Record<string, string | undefined>>;
};

const EVENTS: EventCase[] = [
  {
    event: "billing.renewal.failed",
    level: "error",
    arrange: async ({ stand }) => {
      stand.payment.hooks.beforeCharge = async () => {
        throw new Error(SECRET_REASON);
      };
    },
    dataOf: async ({ subscription: { id: subscriptionId, userId, productId } }) => ({
      subscriptionId,
      userId,
      productId,
      code: "INTERNAL_SERVER_ERROR",
    }),
  },
  {
    event: "billing.renewal.not_put_back",
    level: "warn",
    row: { subscription: { cardToken: null } },
    arrange: async (subscriber) => {
      loseReads(subscriber.stand);

      return refuseRow(subscriber);
    },
    dataOf: async ({ subscription }) => ({
      subscriptionId: subscription.id,
      code: "INTERNAL_SERVER_ERROR",
    }),
  },
  {
    event: "billing.renewal.paid",
    level: "info",
    arrange: async ({ stand }) => payWithCard(stand),
    dataOf: async ({ stand, subscription: { productId } }) => ({
      purchaseId: await chargeIdOf(stand),
      productId,
    }),
  },
  {
    event: "billing.renewal.charge_unconfirmed",
    level: "warn",
    arrange: async ({ stand }) => {
      stand.payment.hooks.beforeCharge = async () => {
        throw new BadGatewayError(SECRET_REASON);
      };
    },
    dataOf: async ({ stand }) => ({ purchaseId: await chargeIdOf(stand), code: "BAD_GATEWAY" }),
  },
  {
    event: "billing.renewal.invoice_unread",
    level: "warn",
    arrange: async ({ stand }) => {
      payWithCard(stand);
      loseReads(stand);
    },
    dataOf: async ({ stand }) => ({ purchaseId: await chargeIdOf(stand), code: "BAD_GATEWAY" }),
  },
  {
    event: "billing.subscription.ended",
    level: "info",
    row: { subscription: { autoRenew: false } },
    arrange: async () => undefined,
    dataOf: async ({ subscription: { id: subscriptionId, productId } }) => ({
      subscriptionId,
      productId,
    }),
  },
  {
    event: "billing.subscription.end_failed",
    level: "error",
    row: { subscription: { autoRenew: false } },
    arrange: refuseRow,
    dataOf: async ({ subscription }) => ({
      subscriptionId: subscription.id,
      code: "INTERNAL_SERVER_ERROR",
    }),
  },
];

describe("what a run says of a subscription", () => {
  it.each(EVENTS)(
    "is one line with its ids and no secret: $event",
    async ({ event, level, row, arrange, dataOf }) => {
      const subscriber = await createSubscriber(ids, row);
      const { buyer } = subscriber.stand;
      const allow = await arrange(subscriber);

      try {
        await runOf(subscriber.stand);
      } finally {
        await allow?.();
      }

      expect(observers.linesOf(event)).toEqual([
        { level, message: event, data: await dataOf(subscriber) },
      ]);

      const said = textOf([observers.lines, observers.reports]);
      const encryptedCard = subscriber.subscription.cardToken ?? CARD_TOKEN;

      for (const secret of [CARD_TOKEN, encryptedCard, TEST_MERCHANT_TOKEN, buyer.email]) {
        expect(said).not.toContain(secret);
      }
    },
  );
});
