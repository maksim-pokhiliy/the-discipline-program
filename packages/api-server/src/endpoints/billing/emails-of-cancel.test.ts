import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { readRow, runOf } from "../../test/billing-run-fixtures";
import { holdTransaction } from "../../test/concurrency";
import { payInvoice } from "../../test/fake-payment";
import { untilAllWait } from "../../test/lock-waiters";
import { LAPSE_MS, listOwedEmails, listOwedKinds } from "../../test/owed-email-reads";
import { createInvoicedPurchase, storedCardOf } from "../../test/payment-fixtures";
import { MS_PER_DAY, MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import {
  after,
  createInvoicedRenewal,
  createSecondCover,
  createSubscriber,
  type RenewingOptions,
  type RowForm,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { settleByMessage } from "../../test/settlement-doors";
import { readSubscription } from "../../test/storefront-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const WEEK_MS = 7 * MS_PER_DAY;
const ANY_LOCK = "";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const cancel = ({ stand, subscription }: Subscriber) =>
  createBillingSubscriptionApi({ now: stand.clock.now }).cancel(stand.buyer.id, subscription.id);

type Route = "alone" | "with a shared plan";

const createOn = async (route: Route, row: RenewingOptions): Promise<Subscriber> => {
  const subscriber = await createSubscriber(ids, row);

  if (route === "with a shared plan") {
    await createSecondCover(ids, subscriber.stand);
  }

  return subscriber;
};

const kindsOf = ({ stand }: Subscriber) => listOwedKinds(stand.buyer.id);

const ROUTES: Route[] = ["alone", "with a shared plan"];

const FIRST_CANCELS: {
  when: string;
  form: RowForm;
  accessEndsAt: Date;
  isAccessOver: boolean;
}[] = [
  {
    when: "before the end",
    form: "running",
    accessEndsAt: after(PURCHASE_NOW, WEEK_MS),
    isAccessOver: false,
  },
  {
    when: "in the grace",
    form: "in-grace",
    accessEndsAt: PURCHASE_NOW,
    isAccessOver: true,
  },
];

const CASES = FIRST_CANCELS.flatMap((row) => ROUTES.map((route) => ({ ...row, route })));

describe("the email of a cancel", () => {
  it.each(CASES)(
    "tells the end of the access once: $when, $route",
    async ({ form, route, accessEndsAt, isAccessOver }) => {
      const subscriber = await createOn(route, { form });
      const { stand, subscription } = subscriber;
      const canceledAt = stand.clock.now();

      await cancel(subscriber);
      stand.clock.advance(MS_PER_HOUR);
      await cancel(subscriber);
      await runOf(stand);

      expect(await listOwedEmails(stand.buyer.id)).toEqual([
        {
          eventKey: `canceled:${subscription.id}:${subscription.currentPeriodEnd.toISOString()}`,
          kind: "CANCELED",
          facts: { productTitle: stand.onSale.product.title, accessEndsAt, isAccessOver },
          createdAt: canceledAt,
          lapsesAt: after(canceledAt, LAPSE_MS),
        },
      ]);
    },
  );

  it("tells that the access is over when the period had ended and was not charged yet", async () => {
    const subscriber = await createSubscriber(ids, { form: "due" });
    const { stand } = subscriber;

    stand.clock.advance(MS_PER_HOUR);
    await cancel(subscriber);

    expect(await listOwedEmails(stand.buyer.id)).toMatchObject([
      { kind: "CANCELED", facts: { accessEndsAt: stand.clock.now(), isAccessOver: true } },
    ]);
  });
});

describe("a second cancel", () => {
  it("that only moves its date is not told of, and the first one of the next period is", async () => {
    const subscriber = await createSubscriber(ids, { form: "running" });
    const { stand, subscription } = subscriber;
    const page = await createInvoicedPurchase(stand, { autoRenew: true, kind: "EXTENSION" });

    await cancel(subscriber);
    stand.clock.advance(MS_PER_HOUR);
    await cancel(subscriber);

    const afterTheSecond = { ...(await readRow(stand)), kinds: await kindsOf(subscriber) };
    const movedTo = stand.clock.now();

    stand.clock.advance(MS_PER_HOUR);
    payInvoice(page.invoice, stand.clock.now(), storedCardOf(stand.buyer.id));
    await settleByMessage(stand, page);

    const paid = await readRow(stand);

    stand.clock.advance(MS_PER_HOUR);
    await cancel(subscriber);

    expect(afterTheSecond).toMatchObject({ canceledAt: movedTo, kinds: ["CANCELED"] });
    expect((await listOwedEmails(stand.buyer.id)).map(({ eventKey }) => eventKey)).toEqual([
      `canceled:${subscription.id}:${subscription.currentPeriodEnd.toISOString()}`,
      `active:${page.purchase.id}`,
      `canceled:${subscription.id}:${paid.currentPeriodEnd.toISOString()}`,
    ]);
  });

  it.each(ROUTES)(
    "that stops nothing is not told of after a late payment gave the row another period: %s",
    async (route) => {
      const subscriber = await createOn(route, { form: "due" });
      const { stand, subscription } = subscriber;
      const late = await createInvoicedRenewal(stand);

      await cancel(subscriber);
      stand.clock.advance(MS_PER_HOUR);
      payInvoice(late.invoice, stand.clock.now());
      await settleByMessage(stand, late);

      const paid = await readRow(stand);

      await createInvoicedPurchase(stand, { autoRenew: true, kind: "EXTENSION" });
      stand.clock.advance(MS_PER_HOUR);
      await cancel(subscriber);

      expect((await listOwedEmails(stand.buyer.id)).map(({ eventKey }) => eventKey)).toEqual([
        `canceled:${subscription.id}:${subscription.currentPeriodEnd.toISOString()}`,
        `renewed:${late.purchase.id}`,
      ]);
      expect(paid).toMatchObject({ status: "CANCELED" });
      expect(paid.currentPeriodEnd.getTime()).toBeGreaterThan(stand.clock.now().getTime());
      expect(await readRow(stand)).toMatchObject({
        status: "CANCELED",
        canceledAt: stand.clock.now(),
        currentPeriodEnd: paid.currentPeriodEnd,
      });
    },
  );

  it("made at the same moment as the first is not told of", async () => {
    const subscriber = await createSubscriber(ids, { form: "running" });
    const { id } = subscriber.subscription;
    const held = await holdTransaction(
      (tx) => tx.$executeRaw`SELECT 1 FROM app_subscriptions WHERE id = ${id} FOR UPDATE`,
    );
    const cancelling = [cancel(subscriber), cancel(subscriber)];

    try {
      await untilAllWait(cancelling, ANY_LOCK);
    } finally {
      await held.commit();
      await Promise.allSettled(cancelling);
    }

    expect(await Promise.all(cancelling)).toMatchObject([
      { status: "CANCELED" },
      { status: "CANCELED" },
    ]);
    expect(await kindsOf(subscriber)).toEqual(["CANCELED"]);
  });
});

const cancelRow = async (row: RenewingOptions) => {
  const subscriber = await createSubscriber(ids, row);
  const { status } = await cancel(subscriber);

  return { status, kinds: await kindsOf(subscriber) };
};

describe("a cancel that is not told of", () => {
  it("is that of a row that has ended or was not paid through Monobank", async () => {
    expect({
      ended: await cancelRow({ form: "expired" }),
      manual: await cancelRow({ form: "running", subscription: { provider: "MANUAL" } }),
      paid: await cancelRow({ form: "running" }),
    }).toEqual({
      ended: { status: "EXPIRED", kinds: [] },
      manual: { status: "CANCELED", kinds: [] },
      paid: { status: "CANCELED", kinds: ["CANCELED"] },
    });
  });
});

describe("a cancel that finds the grace over", () => {
  it.each(ROUTES)("brings the end and no cancel: %s", async (route) => {
    const subscriber = await createOn(route, { form: "in-grace" });

    subscriber.stand.clock.advance(MS_PER_DAY);

    expect(await cancel(subscriber)).toMatchObject({ status: "EXPIRED" });
    expect(await kindsOf(subscriber)).toEqual(["CLOSED"]);
  });
});

describe("a cancel whose email the database refuses", () => {
  it.each(ROUTES)("changes nothing, and the next one is told of once: %s", async (route) => {
    const subscriber = await createOn(route, { form: "running" });
    const { subscription } = subscriber;
    const refusal = await refuseWrites({
      table: "app_billing_emails",
      column: "subscriptionId",
      value: subscription.id,
    });

    try {
      await expect(cancel(subscriber)).rejects.toThrow();
      expect(await refusal.countRefused()).toBeGreaterThan(0);
      expect(await readSubscription(subscription.id)).toEqual(subscription);
    } finally {
      await refusal.allow();
    }

    expect(await cancel(subscriber)).toMatchObject({ status: "CANCELED" });
    expect(await kindsOf(subscriber)).toEqual(["CANCELED"]);
  });
});
