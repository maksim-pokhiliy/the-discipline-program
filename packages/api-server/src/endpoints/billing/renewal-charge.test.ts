import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import type { ChargeStoredCardInput } from "../../infrastructure/payment/port";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  DECLINED_BY_BANK,
  declineCharges,
  errorEventsOf,
  isOpenAt,
  listRenewalPayments,
  listRenewals,
  payCharges,
  readRow,
  renew,
  withoutPause,
} from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { CARD_TOKEN } from "../../test/payment-fixtures";
import { MS_PER_MINUTE } from "../../test/purchase-stand";
import {
  after,
  createSubscriber,
  GRACE_MS,
  NEXT_PERIOD_END,
  PERIOD_END,
  REPEAT_MS,
} from "../../test/renewal-fixtures";

const LATE_MS = 7 * MS_PER_MINUTE;
const CHALLENGE = { challengeUrl: "https://bank.example.test/3ds" };

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createLateSubscriber = async () => {
  const subscriber = await createSubscriber(ids);

  subscriber.stand.clock.advance(LATE_MS);

  return subscriber;
};

describe("the charge of a period that ended", () => {
  it("asks for the sold amount once, under the id of its record and with the stored card", async () => {
    const { stand } = await createLateSubscriber();
    const { product, price } = stand.onSale;
    const inputs: ChargeStoredCardInput[] = [];

    payCharges(stand);
    stand.payment.hooks.beforeCharge = async (input) => {
      inputs.push(input);
    };

    expect(await renew(stand)).toEqual({ kind: "PAID" });

    const [record] = await listRenewals(stand);

    expect(inputs).toEqual([
      {
        cardToken: CARD_TOKEN,
        amountCents: price.amountCents,
        currency: "UAH",
        reference: record?.id,
        description: `${product.title}, 4 weeks`,
        basketLine: { name: product.title, code: product.id },
        webhookUrl: "http://localhost:3002/api/billing/monobank/webhook",
      },
    ]);
  });

  it("is made with no transaction open, the athlete's lock free and the record written", async () => {
    const { stand } = await createLateSubscriber();
    const seen: unknown[] = [];

    const look = async (): Promise<void> => {
      const [connections] = await cleanupRaw.$queryRaw<unknown[]>`
        select pg_try_advisory_xact_lock(hashtext(${`billing-purchase:${stand.buyer.id}`})) as "isLockFree",
          (select count(*)::int from pg_stat_activity
            where datname = current_database() and state like 'idle in transaction%') as "openTransactions"`;

      seen.push({ connections, stages: (await listRenewals(stand)).map(({ stage }) => stage) });
    };

    payCharges(stand);
    stand.payment.hooks.beforeCharge = look;

    expect(await renew(stand)).toEqual({ kind: "PAID" });
    expect(seen).toEqual([
      { connections: { isLockFree: true, openTransactions: 0 }, stages: ["CLAIMED"] },
    ]);
  });

  it("opens the next period at the old end when it is paid", async () => {
    const { stand } = await createLateSubscriber();
    const paidAt = stand.clock.now();

    payCharges(stand);

    expect(await renew(stand)).toEqual({ kind: "PAID" });
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      autoRenew: true,
      currentPeriodStart: PERIOD_END,
      currentPeriodEnd: NEXT_PERIOD_END,
      graceEndsAt: null,
      nextChargeAt: null,
    });
    expect(await listRenewals(stand)).toMatchObject([
      {
        stage: "PAID",
        deliveredAt: expect.any(Date),
        providerRef: stand.payment.invoices.at(-1)?.providerRef,
      },
    ]);
    expect(await listRenewalPayments(stand)).toMatchObject([
      {
        amountCents: stand.onSale.price.amountCents,
        paidAt,
        periodStart: PERIOD_END,
        periodEnd: NEXT_PERIOD_END,
      },
    ]);
  });

  it.each([
    ["by the issuing bank", DECLINED_BY_BANK, DECLINED_BY_BANK],
    ["by the buyer", "1014", "1014"],
    ["without a code", null, "NO_CODE"],
  ])("opens the grace at the instant it is declined: %s", async (_name, code, stored) => {
    const { stand } = await createLateSubscriber();
    const declinedAt = stand.clock.now();

    declineCharges(stand, code);

    expect(await renew(stand)).toEqual({ kind: "DECLINED" });
    expect(await readRow(stand)).toMatchObject({
      status: "PAST_DUE",
      autoRenew: true,
      currentPeriodEnd: PERIOD_END,
      graceEndsAt: after(declinedAt, GRACE_MS),
      nextChargeAt: after(declinedAt, REPEAT_MS),
    });
    expect(await listRenewals(stand)).toMatchObject([{ stage: "CLOSED", failureCode: stored }]);
    expect(await listRenewalPayments(stand)).toEqual([]);
    expect(errorEventsOf(observers)).toEqual([]);
  });

  it.each([
    ["of the merchant's settings", "1000"],
    ["that stands in both of the bank's lists", "82"],
    ["that no list knows", "9999"],
  ])("keeps the access when the invoice fails with a code %s", async (_name, code) => {
    const { stand, subscription } = await createLateSubscriber();

    declineCharges(stand, code);

    expect(await renew(stand)).toEqual({ kind: "NOT_TAKEN" });

    const row = await readRow(stand);

    expect(withoutPause(row)).toEqual(withoutPause(subscription));
    expect(row.nextChargeAt).toEqual(after(stand.clock.now(), REPEAT_MS));
    expect(isOpenAt(row, stand.clock.now())).toBe(true);
    expect(await listRenewals(stand)).toMatchObject([{ stage: "CLOSED", failureCode: code }]);
    expect(errorEventsOf(observers)).toEqual(["billing.renewal.not_by_card"]);
  });

  it("keeps the access when the invoice expires", async () => {
    const { stand, subscription } = await createLateSubscriber();

    stand.payment.hooks.onCharge = async (invoice) => {
      invoice.status = "EXPIRED";
    };

    expect(await renew(stand)).toEqual({ kind: "NOT_TAKEN" });
    expect(withoutPause(await readRow(stand))).toEqual(withoutPause(subscription));
    expect(await listRenewals(stand)).toMatchObject([{ stage: "CLOSED", failureCode: "EXPIRED" }]);
    expect(errorEventsOf(observers)).toHaveLength(1);
  });
});

describe("a charge that the bank answers with a challenge", () => {
  it("is a decline, and the invoice is not read", async () => {
    const { stand } = await createLateSubscriber();

    stand.payment.hooks.onCharge = async () => CHALLENGE;

    expect(await renew(stand)).toEqual({ kind: "DECLINED" });
    expect(await readRow(stand)).toMatchObject({
      status: "PAST_DUE",
      graceEndsAt: after(stand.clock.now(), GRACE_MS),
    });
    expect(await listRenewals(stand)).toMatchObject([
      { stage: "CLOSED", failureCode: "CHALLENGE" },
    ]);
    expect(stand.payment.countCalls("fetchPurchase")).toBe(0);
  });

  it("is applied when a message tells later that it was paid", async () => {
    const { stand } = await createLateSubscriber();

    stand.payment.hooks.onCharge = async () => CHALLENGE;

    expect(await renew(stand)).toEqual({ kind: "DECLINED" });

    const invoice = stand.payment.invoiceFor((await listRenewals(stand))[0]?.id ?? "");

    stand.clock.advance(MS_PER_MINUTE);
    payInvoice(invoice, stand.clock.now());
    await stand.webhook.receive(stand.payment.tell(invoice));

    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      currentPeriodStart: PERIOD_END,
      currentPeriodEnd: NEXT_PERIOD_END,
      graceEndsAt: null,
    });
    expect(await listRenewals(stand)).toMatchObject([{ stage: "PAID" }]);
  });
});

describe("the invoice id of a charge", () => {
  it("is stored before the invoice is read, and stays when the read fails", async () => {
    const { stand, subscription } = await createLateSubscriber();
    const storedAtRead: (string | null)[] = [];

    payCharges(stand);
    stand.payment.hooks.beforeFetch = async () => {
      storedAtRead.push(...(await listRenewals(stand)).map(({ providerRef }) => providerRef));

      throw new TimeoutError("monobank did not answer in time");
    };

    expect(await renew(stand)).toEqual({ kind: "UNANSWERED" });

    const providerRef = stand.payment.invoices.at(-1)?.providerRef;

    expect(storedAtRead).toEqual([providerRef]);
    expect(await listRenewals(stand)).toMatchObject([{ stage: "CLAIMED", providerRef }]);
    expect(withoutPause(await readRow(stand))).toEqual(withoutPause(subscription));
    expect(countCharges(stand)).toBe(1);
  });
});

describe("a period that is not over", () => {
  it("is not charged one millisecond before its end", async () => {
    const { stand } = await createSubscriber(ids);

    stand.clock.advance(-1);

    expect(await renew(stand)).toEqual({ kind: "NOT_CHARGED", reason: "NOT_DUE" });
    expect(await listRenewals(stand)).toEqual([]);
  });
});
