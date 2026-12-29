import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  DECLINED_BY_BANK,
  declineCharges,
  listRenewals,
  readRow,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { failInvoice } from "../../test/fake-payment";
import {
  createClosedCharges,
  createConfirmationPage,
  createInGrace,
  GRACE_AGE_MS,
  PROCESSING_409,
  retry,
  retryOutcome,
  withoutUpdatedAt,
} from "../../test/own-charge-fixtures";
import { MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { createInvoicedRenewal } from "../../test/renewal-fixtures";
import { readPurchase } from "../../test/storefront-fixtures";

const NO_ATTEMPTS_LEFT = {
  kind: "refused",
  statusCode: 409,
  code: "ALREADY_EXISTS",
  details: { reason: "NO_ATTEMPTS_LEFT" },
};
const NOT_COUNTED = [
  "HTTP_401",
  "HTTP_403",
  "CARD_UNREADABLE",
  "REQUEST_INVALID",
  "NOT_FOUND",
  "82",
];

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const declines = (count: number): string[] => Array.from({ length: count }, () => DECLINED_BY_BANK);

const expectSixthRefused = async (stand: PurchaseStand): Promise<void> => {
  const charged = countCharges(stand);
  const row = withoutUpdatedAt(await readRow(stand));
  const records = await listRenewals(stand);

  expect(await retryOutcome(stand)).toMatchObject(NO_ATTEMPTS_LEFT);
  expect(countCharges(stand)).toBe(charged);
  expect(withoutUpdatedAt(await readRow(stand))).toEqual(row);
  expect(await listRenewals(stand)).toHaveLength(records.length);
};

describe("the attempts of one grace", () => {
  it("are five declined ones, and the sixth is refused", async () => {
    const { stand } = await createInGrace(ids);

    declineCharges(stand);

    for (let attempt = 1; attempt <= 5; attempt++) {
      expect(await retry(stand)).toEqual({ outcome: "DECLINED" });
      stand.clock.advance(MS_PER_MINUTE);
    }

    expect(countCharges(stand)).toBe(5);
    await expectSixthRefused(stand);
  });

  it("are not used up by the run, by an earlier grace or by what was not the card's", async () => {
    const { stand } = await createInGrace(ids);

    await createClosedCharges(stand, declines(3), { startedBy: "RUN" });
    await createClosedCharges(stand, declines(2), { startedBy: null });
    await createClosedCharges(stand, declines(1), { ageMs: GRACE_AGE_MS + 1 });
    await createClosedCharges(stand, NOT_COUNTED);
    await createClosedCharges(stand, declines(4));
    declineCharges(stand);

    expect(await retry(stand)).toEqual({ outcome: "DECLINED" });
    await expectSixthRefused(stand);
  });

  it("count a decline from the instant the grace opened", async () => {
    const { stand } = await createInGrace(ids);

    await createClosedCharges(stand, declines(4));
    await createClosedCharges(stand, declines(1), { ageMs: GRACE_AGE_MS });
    await expectSixthRefused(stand);
  });
});

describe("an attempt without an answer among the five", () => {
  it("is counted once the run learns that the card was declined, and not before", async () => {
    const { stand } = await createInGrace(ids);

    await createClosedCharges(stand, declines(4));
    stand.payment.hooks.onCharge = async (invoice) => {
      failInvoice(invoice, stand.clock.now(), DECLINED_BY_BANK);

      throw new TimeoutError("monobank did not answer in time");
    };

    expect(await retry(stand)).toEqual({ outcome: "IN_PROGRESS" });
    expect(await retryOutcome(stand)).toMatchObject(PROCESSING_409);

    const before = withoutUpdatedAt(await readRow(stand));

    stand.clock.advance(6 * MS_PER_MINUTE);
    await runOf(stand);

    expect((await listRenewals(stand)).at(-1)).toMatchObject({
      stage: "CLOSED",
      failureCode: DECLINED_BY_BANK,
    });
    expect(withoutUpdatedAt(await readRow(stand))).toEqual(before);
    await expectSixthRefused(stand);
  });
});

describe("a page left open among the five", () => {
  it.each([
    ["ended by the run", true],
    ["met by the next attempt", false],
  ])("is counted as declined once its hour is over: %s", async (_name, isRunFirst) => {
    const { stand } = await createInGrace(ids);

    await createClosedCharges(stand, declines(4));

    const { purchase } = await createConfirmationPage(stand);

    if (isRunFirst) {
      await runOf(stand);
    } else {
      expect(await retryOutcome(stand)).toMatchObject(NO_ATTEMPTS_LEFT);
    }

    expect(await readPurchase(purchase.id)).toMatchObject({
      stage: "CLOSED",
      failureCode: "CHALLENGE",
    });
    await expectSixthRefused(stand);
  });

  it.each(["EXPIRED", "FAILED"] as const)(
    "stays counted after a late reading of %s",
    async (status) => {
      const { stand } = await createInGrace(ids);

      await createClosedCharges(stand, declines(4));

      const { invoice } = await createInvoicedRenewal(stand, {
        stage: "CLOSED",
        failureCode: "CHALLENGE",
        purchase: { startedBy: "ATHLETE" },
      });

      invoice.status = status;
      await runHourly(stand, 2);

      expect(stand.payment.countCalls("fetchPurchase")).toBe(1);
      await expectSixthRefused(stand);
    },
  );
});
