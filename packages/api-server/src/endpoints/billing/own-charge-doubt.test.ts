import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  DECLINED_BY_BANK,
  declineCharges,
  errorEventsOf,
  listRenewals,
  payCharges,
  readRow,
  runHourly,
} from "../../test/billing-run-fixtures";
import { failInvoice } from "../../test/fake-payment";
import { listOwedKinds } from "../../test/owed-email-reads";
import {
  createInGrace,
  GRACE_AGE_MS,
  GRACE_ENDS_AT,
  REPEAT_AT,
  withoutUpdatedAt,
} from "../../test/own-charge-fixtures";
import { createInvoicedRenewal } from "../../test/renewal-fixtures";
import { settleByMessage } from "../../test/settlement-doors";

const HOURS_INTO_THE_DOUBT = 30;
const HOURS_TO_THE_LAST_OF_THE_GRACE = 14;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createUnanswered = async () => {
  const { stand } = await createInGrace(ids);
  const attempt = await createInvoicedRenewal(stand, {
    ageMs: GRACE_AGE_MS,
    isRefStored: false,
    purchase: { startedBy: "ATHLETE" },
  });

  return { stand, attempt };
};

describe("the automatic repeat beside an own attempt in doubt", () => {
  it("is not made and keeps its date hour after hour, and only the attempt is told of, once", async () => {
    const { stand } = await createUnanswered();
    const before = withoutUpdatedAt(await readRow(stand));
    const hourly: unknown[] = [];

    payCharges(stand);

    for (let hour = 0; hour < HOURS_INTO_THE_DOUBT; hour++) {
      await runHourly(stand, 1);
      hourly.push(withoutUpdatedAt(await readRow(stand)));
    }

    expect(before).toMatchObject({ nextChargeAt: REPEAT_AT, graceEndsAt: GRACE_ENDS_AT });
    expect(hourly).toEqual(hourly.map(() => before));
    expect(errorEventsOf(observers)).toEqual(["billing.renewal.unanswered"]);
    expect(observers.reports).toHaveLength(1);
    expect(countCharges(stand)).toBe(0);
    expect(await listRenewals(stand)).toMatchObject([
      { startedBy: "ATHLETE", stage: "UNCONFIRMED" },
    ]);
    expect(await listOwedKinds(stand.buyer.id)).toEqual([]);
  });

  it("is made once by the next run after a message tells the decline, and brings the last day", async () => {
    const { stand, attempt } = await createUnanswered();

    declineCharges(stand);
    await runHourly(stand, HOURS_INTO_THE_DOUBT);
    failInvoice(attempt.invoice, stand.clock.now(), DECLINED_BY_BANK);
    await settleByMessage(stand, attempt);

    const chargedBefore = countCharges(stand);

    await runHourly(stand, 1);

    expect({ chargedBefore, chargedByTheNextRun: countCharges(stand) }).toEqual({
      chargedBefore: 0,
      chargedByTheNextRun: 1,
    });
    expect(await listOwedKinds(stand.buyer.id)).toEqual(["LAST_DAY"]);

    await runHourly(stand, HOURS_TO_THE_LAST_OF_THE_GRACE);

    expect(countCharges(stand)).toBe(1);
    expect(await listRenewals(stand)).toMatchObject([
      { startedBy: "ATHLETE", stage: "CLOSED", failureCode: DECLINED_BY_BANK },
      { startedBy: "RUN", stage: "CLOSED", failureCode: DECLINED_BY_BANK },
    ]);
    expect(await readRow(stand)).toMatchObject({
      status: "PAST_DUE",
      graceEndsAt: GRACE_ENDS_AT,
    });
    expect(await listOwedKinds(stand.buyer.id)).toEqual(["LAST_DAY"]);
  });
});
