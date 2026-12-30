import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  listRenewalPayments,
  listRenewals,
  payCharges,
  readRow,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import {
  createInGrace,
  GRACE_ENDS_AT,
  GRACE_OPENED_AT,
  invoiceOfLastCharge,
  openConfirmation,
  PAID_ONWARDS_TO,
  periodOf,
  REPEAT_AT,
  retry,
} from "../../test/own-charge-fixtures";
import { MS_PER_HOUR, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

const PERIOD_AFTER_NEXT_END = new Date("2027-05-05T09:00:00.000Z");
const OWED_PERIOD = { periodStart: GRACE_OPENED_AT, periodEnd: PAID_ONWARDS_TO };

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const paidPeriods = async (stand: PurchaseStand) =>
  (await listRenewalPayments(stand)).map(periodOf);

describe("an own attempt in the last minute of the grace", () => {
  const LAST_MINUTE = after(GRACE_ENDS_AT, -MS_PER_MINUTE);

  it("holds the end while it is at the bank, and a payment after it starts its own period", async () => {
    const { stand } = await createInGrace(ids);
    const statusesAtTheEnd: string[] = [];
    const paidAt = after(GRACE_ENDS_AT, 2 * MS_PER_MINUTE);

    stand.clock.set(LAST_MINUTE);
    stand.payment.hooks.onCharge = async (invoice) => {
      stand.clock.set(after(GRACE_ENDS_AT, MS_PER_MINUTE));
      await runOf(stand);
      statusesAtTheEnd.push((await readRow(stand)).status);
      stand.clock.set(paidAt);
      payInvoice(invoice, paidAt);
    };

    expect(await retry(stand)).toEqual({ outcome: "PAID" });
    expect(statusesAtTheEnd).toEqual(["PAST_DUE"]);
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      autoRenew: true,
      currentPeriodStart: paidAt,
    });
    expect(await listRenewalPayments(stand)).toMatchObject([{ periodStart: paidAt }]);
    expect(countCharges(stand)).toBe(1);
  });

  it("holds the end for the hour of its page, and a payment on it starts its own period", async () => {
    const { stand } = await createInGrace(ids);

    stand.clock.set(LAST_MINUTE);
    await openConfirmation(stand);

    const invoice = await invoiceOfLastCharge(stand);
    const paidAt = after(GRACE_ENDS_AT, 40 * MS_PER_MINUTE);

    stand.clock.set(after(GRACE_ENDS_AT, 30 * MS_PER_MINUTE));
    await runOf(stand);
    expect(await readRow(stand)).toMatchObject({ status: "PAST_DUE" });

    stand.clock.set(paidAt);
    payInvoice(invoice, paidAt);
    await stand.webhook.receive(stand.payment.tell(invoice));

    expect(await readRow(stand)).toMatchObject({ status: "ACTIVE", currentPeriodStart: paidAt });
    expect(await listRenewalPayments(stand)).toMatchObject([{ periodStart: paidAt }]);
  });

  it("lets the row end once its page is over", async () => {
    const { stand } = await createInGrace(ids);

    stand.clock.set(LAST_MINUTE);

    const { expiresAt } = await openConfirmation(stand);

    stand.clock.set(expiresAt);
    expect(await runOf(stand)).toMatchObject({ ended: 1 });
    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED", endedAt: GRACE_ENDS_AT });
    expect(await paidPeriods(stand)).toEqual([]);
  });
});

describe("a page of an own attempt that is paid after its hour", () => {
  const giveUpPage = async () => {
    const { stand } = await createInGrace(ids);
    const { expiresAt } = await openConfirmation(stand);
    const invoice = await invoiceOfLastCharge(stand);

    payCharges(stand);
    stand.clock.set(expiresAt);
    await runOf(stand);
    expect(await listRenewals(stand)).toMatchObject([{ stage: "CLOSED" }]);

    return { stand, invoice };
  };

  const DOORS = [
    { door: "with its message", isTold: true },
    { door: "without its message", isTold: false },
  ];
  const CASES = DOORS.flatMap((door) => [
    { ...door, period: "the owed period", isRepeated: false, periods: [OWED_PERIOD] },
    {
      ...door,
      period: "the period after the repeat",
      isRepeated: true,
      periods: [OWED_PERIOD, { periodStart: PAID_ONWARDS_TO, periodEnd: PERIOD_AFTER_NEXT_END }],
    },
  ]);

  it.each(CASES)("buys $period, $door", async ({ isTold, isRepeated, periods }) => {
    const { stand, invoice } = await giveUpPage();

    if (isRepeated) {
      stand.clock.set(REPEAT_AT);
      await runOf(stand);
      expect(countCharges(stand)).toBe(2);
    }

    payInvoice(invoice, after(stand.clock.now(), MS_PER_MINUTE));
    stand.clock.advance(2 * MS_PER_MINUTE);

    if (isTold) {
      await stand.webhook.receive(stand.payment.tell(invoice));
    } else {
      stand.clock.advance(MS_PER_HOUR);
      await runOf(stand);
    }

    expect(await paidPeriods(stand)).toEqual(periods);
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      currentPeriodEnd: periods.at(-1)?.periodEnd,
    });

    await runHourly(stand, 2);
    expect(countCharges(stand)).toBe(isRepeated ? 2 : 1);
    expect(await paidPeriods(stand)).toEqual(periods);
  });
});
