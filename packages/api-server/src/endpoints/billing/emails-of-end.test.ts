import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { createNeighbour, readRow, runHourly, runOf } from "../../test/billing-run-fixtures";
import { holdTransaction, outcomeOf } from "../../test/concurrency";
import { refundInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { holdAthleteLock, untilAllWait } from "../../test/lock-waiters";
import { LAPSE_MS, listOwedEmails, listOwedKinds } from "../../test/owed-email-reads";
import { MS_PER_DAY, MS_PER_HOUR, type PurchaseStand } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import {
  after,
  createSubscriber,
  GRACE_MS,
  type RenewingOptions,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { settleByMessage } from "../../test/settlement-doors";

import { createBillingSubscriptionApi } from "./subscription";

const TO_THE_END_OF_THE_GRACE_MS = MS_PER_DAY;
const ANY_LOCK = "";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createAtTheEndOfTheGrace = async (
  onSale: Parameters<typeof createSubscriber>[1] = {},
): Promise<Subscriber> => {
  const subscriber = await createSubscriber(ids, { form: "in-grace", ...onSale });

  subscriber.stand.clock.advance(TO_THE_END_OF_THE_GRACE_MS);

  return subscriber;
};

type EndWriter = (subscriber: Subscriber) => Promise<unknown>;

const endByRun: EndWriter = ({ stand }) => runOf(stand);

const cancel: EndWriter = ({ stand, subscription }) =>
  outcomeOf(
    createBillingSubscriptionApi({ now: stand.clock.now }).cancel(stand.buyer.id, subscription.id),
  );

const refund: EndWriter = async ({ stand, ...paid }) => {
  refundInvoice(paid.invoice, stand.clock.now());
  await settleByMessage(stand, paid);
};

const WRITERS: [name: string, end: EndWriter][] = [
  ["the run", endByRun],
  ["a cancel", cancel],
  ["a refund", refund],
];

describe("the email of a grace that ran out", () => {
  it.each(WRITERS)("is owed once, whoever ends the row first: %s", async (_name, end) => {
    const subscriber = await createAtTheEndOfTheGrace();
    const { stand, subscription } = subscriber;
    const graceEndsAt = stand.clock.now();

    await end(subscriber);
    await runHourly(stand, 2);

    expect(await listOwedEmails(stand.buyer.id)).toEqual([
      {
        eventKey: `closed:${subscription.id}:${graceEndsAt.toISOString()}`,
        kind: "CLOSED",
        facts: {
          productTitle: stand.onSale.product.title,
          graceEndsAt,
          canBuyAgain: true,
        },
        createdAt: graceEndsAt,
        lapsesAt: after(graceEndsAt, LAPSE_MS),
      },
    ]);
    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED", endedAt: graceEndsAt });
  });

  it("says that it cannot be bought again when the product is off sale", async () => {
    const { stand } = await createAtTheEndOfTheGrace({
      onSale: { product: { isActive: false } },
    });

    await runOf(stand);

    expect(await listOwedEmails(stand.buyer.id)).toMatchObject([
      { kind: "CLOSED", facts: { canBuyAgain: false } },
    ]);
  });
});

const holdRow = ({ subscription: { id } }: Subscriber) =>
  holdTransaction(
    (tx) => tx.$executeRaw`SELECT 1 FROM app_subscriptions WHERE id = ${id} FOR UPDATE`,
  );

const holdAthlete = ({ stand }: Subscriber) => holdAthleteLock(stand.buyer.id);

const MEETINGS = [
  { who: "two runs", hold: holdAthlete, writers: [endByRun, endByRun] },
  { who: "the run and a cancel", hold: holdRow, writers: [endByRun, cancel] },
  { who: "a cancel and the run", hold: holdRow, writers: [cancel, endByRun] },
  { who: "the run and a refund", hold: holdAthlete, writers: [endByRun, refund] },
  { who: "a refund and the run", hold: holdAthlete, writers: [refund, endByRun] },
];

describe("two that end one grace at once", () => {
  it.each(MEETINGS)("owe one email: $who", async ({ hold, writers }) => {
    const subscriber = await createAtTheEndOfTheGrace();
    const held = await hold(subscriber);
    const ending: Promise<unknown>[] = [];

    try {
      for (const end of writers) {
        ending.push(end(subscriber));
        await untilAllWait(ending, ANY_LOCK);
      }
    } finally {
      await held.commit();
      await Promise.allSettled(ending);
    }

    await Promise.all(ending);

    expect(await listOwedKinds(subscriber.stand.buyer.id)).toEqual(["CLOSED"]);
  });
});

const RENEWS_NO_MORE = { autoRenew: false, cardToken: null };

const SILENT_ENDS: { name: string; row: RenewingOptions; isDeleted?: boolean }[] = [
  { name: "a one-off period", row: { form: "due", subscription: RENEWS_NO_MORE } },
  {
    name: "a cancelled row",
    row: { form: "cancelled", subscription: {} },
  },
  {
    name: "a grace whose renewal was stopped",
    row: { form: "in-grace", subscription: RENEWS_NO_MORE },
  },
  { name: "a grace of a deleted athlete", row: { form: "in-grace" }, isDeleted: true },
  {
    name: "a grace of a manual row",
    row: { form: "in-grace", subscription: { provider: "MANUAL" } },
  },
];

const readEnd = async (stand: PurchaseStand) => ({
  status: (await readRow(stand)).status,
  kinds: await listOwedKinds(stand.buyer.id),
});

describe("an end that is not told of", () => {
  it.each(SILENT_ENDS)(
    "brings nothing beside a grace that ran out: $name",
    async ({ row, isDeleted = false }) => {
      const { stand } = await createSubscriber(ids, { form: "in-grace" });
      const silent = await createNeighbour(ids, stand, row);

      if (isDeleted) {
        await cleanupRaw.user.update({
          where: { id: silent.buyer.id },
          data: { deletedAt: stand.clock.now() },
        });
      }

      stand.clock.set(after((await readRow(silent)).currentPeriodEnd, GRACE_MS));
      await runOf(stand);

      expect({ silent: await readEnd(silent), told: await readEnd(stand) }).toEqual({
        silent: { status: "EXPIRED", kinds: [] },
        told: { status: "EXPIRED", kinds: ["CLOSED"] },
      });
    },
  );
});

const refundAt = async (ms: number) => {
  const subscriber = await createSubscriber(ids, { form: "in-grace" });
  const { stand } = subscriber;

  stand.clock.advance(ms);
  await refund(subscriber);
  await runHourly(stand, 1);

  return readEnd(stand);
};

describe("a full refund of a row in the grace", () => {
  it("brings the end only once the grace is over", async () => {
    expect({
      atTheEnd: await refundAt(TO_THE_END_OF_THE_GRACE_MS),
      before: await refundAt(TO_THE_END_OF_THE_GRACE_MS - 1),
    }).toEqual({
      atTheEnd: { status: "EXPIRED", kinds: ["CLOSED"] },
      before: { status: "EXPIRED", kinds: [] },
    });
  });
});

describe("an end that the database refuses to write", () => {
  it.each([
    ["at the subscription", "app_subscriptions", "id"],
    ["at its email", "app_billing_emails", "subscriptionId"],
  ] as const)(
    "is written whole by the next run and told of once: %s",
    async (_n, table, column) => {
      const { stand, subscription } = await createAtTheEndOfTheGrace();
      const refusal = await refuseWrites({ table, column, value: subscription.id });

      try {
        expect(await runOf(stand)).toMatchObject({ ended: 0 });
        expect(await readRow(stand)).toMatchObject({ status: "PAST_DUE" });
      } finally {
        await refusal.allow();
      }

      stand.clock.advance(MS_PER_HOUR);

      expect(await runOf(stand)).toMatchObject({ ended: 1 });
      expect(await listOwedKinds(stand.buyer.id)).toEqual(["CLOSED"]);
    },
  );
});
