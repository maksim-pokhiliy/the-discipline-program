import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PaymentsUnavailableError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling, textOf } from "../../test/billing-observers";
import { createNeighbour, readRow, runOf } from "../../test/billing-run-fixtures";
import { createFakeEmail } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import { holdAthleteLock, untilAllWait } from "../../test/lock-waiters";
import { listOwedKinds } from "../../test/owed-email-reads";
import { createInvoicedPurchase } from "../../test/payment-fixtures";
import { MS_PER_HOUR, type PurchaseStand } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import {
  after,
  createRenewalRecord,
  createSubscriber,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { createProductOnSale } from "../../test/storefront-fixtures";
import { archiveSoldPlan, IN_ELEVEN_DAYS, NOTICE_MS } from "../../test/upcoming-end-fixtures";

import { createBillingRunApi } from "./billing-run";
import { createBillingSubscriptionApi } from "./subscription";

const PERIOD_ENDS_AT = IN_ELEVEN_DAYS;
const NOTICED_AT = after(PERIOD_ENDS_AT, -NOTICE_MS);
const RUNNING = { form: "running", endsAt: PERIOD_ENDS_AT } as const;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createClosed = async (): Promise<Subscriber> => {
  const subscriber = await createSubscriber(ids, RUNNING);

  await archiveSoldPlan(subscriber.stand);
  subscriber.stand.clock.set(NOTICED_AT);

  return subscriber;
};

const kindsOf = ({ buyer }: PurchaseStand) => listOwedKinds(buyer.id);

const PAYMENTS_IN_PROGRESS = [
  {
    payment: "a charge at the bank",
    begin: (stand: PurchaseStand) => createRenewalRecord(stand),
  },
  {
    payment: "an open page of the product",
    begin: async (stand: PurchaseStand) =>
      (await createInvoicedPurchase(stand, { autoRenew: true })).purchase,
  },
  {
    payment: "an open page of another product",
    begin: async (stand: PurchaseStand) => {
      const onSale = await createProductOnSale(ids, { plans: stand.onSale.plans });

      return (await createInvoicedPurchase({ ...stand, onSale })).purchase;
    },
  },
];

describe("a closed program of a row with a payment in progress", () => {
  it.each(PAYMENTS_IN_PROGRESS)("waits for the next run: $payment", async ({ begin }) => {
    const { stand, subscription } = await createClosed();
    const { id } = await begin(stand);
    const during = await runOf(stand);
    const rowDuring = await readRow(stand);
    const kindsDuring = await kindsOf(stand);

    await cleanupRaw.purchase.update({ where: { id }, data: { stage: "CLOSED" } });
    stand.clock.advance(MS_PER_HOUR);

    const next = await runOf(stand);

    expect([during.notices, next.notices]).toEqual([0, 1]);
    expect(kindsDuring).toEqual([]);
    expect(rowDuring).toMatchObject({ autoRenew: true, cardToken: subscription.cardToken });
    expect(await kindsOf(stand)).toEqual(["PROGRAM_CLOSED"]);
  });
});

describe("two runs at once over one closed program", () => {
  it("owe one email, count one notice and send one email", async () => {
    const { stand } = await createClosed();
    const mail = createFakeEmail();
    const held = await holdAthleteLock(stand.buyer.id);
    const running = [runOf(stand, mail), runOf(stand, mail)];

    try {
      await untilAllWait(running, "pg_advisory_xact_lock").catch(() => undefined);
    } finally {
      await held.commit();
      await Promise.allSettled(running);
    }

    const reports = await Promise.all(running);

    expect(await kindsOf(stand)).toEqual(["PROGRAM_CLOSED"]);
    expect(reports.reduce((total, { notices }) => total + notices, 0)).toBe(1);
    expect(mail.sent).toHaveLength(1);
  });
});

describe("a notice that the database refuses to write", () => {
  it.each([
    ["at the subscription", "app_subscriptions", "id"],
    ["at its email", "app_billing_emails", "subscriptionId"],
  ] as const)(
    "changes nothing, is one error, stops nobody and comes with the next run: %s",
    async (_name, table, column) => {
      const { stand, subscription } = await createClosed();
      const neighbour = await createNeighbour(ids, stand, RUNNING);

      await archiveSoldPlan(neighbour);

      const refusal = await refuseWrites({ table, column, value: subscription.id });

      try {
        expect(await runOf(stand)).toMatchObject({ notices: 1 });
        expect(await readRow(stand)).toEqual(subscription);
        expect(await kindsOf(neighbour)).toEqual(["PROGRAM_CLOSED"]);
      } finally {
        await refusal.allow();
      }

      const failures = observers.linesOf("billing.subscription.notice_failed");

      expect(failures.map(({ level }) => level)).toEqual(["error"]);
      expect(textOf(failures)).toContain(subscription.id);

      stand.clock.advance(MS_PER_HOUR);

      expect(await runOf(stand)).toMatchObject({ notices: 1 });
      expect(await kindsOf(stand)).toEqual(["PROGRAM_CLOSED"]);
    },
  );
});

describe("a run without the payment variables", () => {
  it("tells of the closed program and of the period that ends, and sends both", async () => {
    const { stand } = await createClosed();
    const oneOff = await createNeighbour(ids, stand, {
      ...RUNNING,
      subscription: { autoRenew: false, cardToken: null },
    });
    const mail = createFakeEmail();
    const report = await createBillingRunApi({
      getPayment: () => {
        throw new PaymentsUnavailableError();
      },
      sendEmail: mail.sendEmail,
      now: stand.clock.now,
    }).run();

    expect(report).toMatchObject({ isPaymentsAvailable: false, notices: 1, reminders: 1 });
    expect(await kindsOf(stand)).toEqual(["PROGRAM_CLOSED"]);
    expect(await kindsOf(oneOff)).toEqual(["ENDS_SOON"]);
    expect(mail.sent.map(({ to }) => to.email).sort()).toEqual(
      [stand.buyer.email, oneOff.buyer.email].sort(),
    );
  });
});

describe("a cancel of a row that was told of its closed program", () => {
  it("is refused as before and brings no second email", async () => {
    const { stand, subscription } = await createClosed();
    const { cancel } = createBillingSubscriptionApi({ now: stand.clock.now });

    await runOf(stand);

    await expect(cancel(stand.buyer.id, subscription.id)).rejects.toMatchObject({
      code: "ALREADY_EXISTS",
    });
    expect(await kindsOf(stand)).toEqual(["PROGRAM_CLOSED"]);
  });
});
