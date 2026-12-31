import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  listRenewals,
  payCharges,
  readRow,
  runOf,
  withoutPause,
} from "../../test/billing-run-fixtures";
import { cleanupRaw } from "../../test/helpers";
import { createSubscriberWithoutPassword } from "../../test/no-password-fixtures";
import { listOwedKinds } from "../../test/owed-email-reads";
import { createInvoicedPurchase } from "../../test/payment-fixtures";
import {
  MS_PER_DAY,
  MS_PER_HOUR,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { after, createRenewalRecord } from "../../test/renewal-fixtures";
import { archiveSoldPlan } from "../../test/upcoming-end-fixtures";

const LINE = "billing.renewal.no_password";

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createDue = async (): Promise<PurchaseStand> => {
  const { stand } = await createSubscriberWithoutPassword(ids, {
    endsAt: after(PURCHASE_NOW, -MS_PER_HOUR),
  });

  payCharges(stand);

  return stand;
};

const expectStopped = async (stand: PurchaseStand): Promise<void> => {
  expect(await listOwedKinds(stand.buyer.id)).toEqual(["NO_PASSWORD"]);
  expect(await readRow(stand)).toMatchObject({
    status: "EXPIRED",
    autoRenew: false,
    cardToken: null,
  });
  expect(countCharges(stand)).toBe(0);
  expect(observers.linesOf(LINE)).toHaveLength(1);
};

const IN_THE_WAY: [
  name: string,
  put: (stand: PurchaseStand) => Promise<{ purchase: { id: string } }>,
][] = [
  [
    "a charge that is on its way to the bank",
    async (stand) => ({ purchase: await createRenewalRecord(stand, { ageMs: MS_PER_HOUR / 2 }) }),
  ],
  ["a page of his own that can still be paid", (stand) => createInvoicedPurchase(stand)],
  [
    "a charge that has no answer",
    async (stand) => ({
      purchase: await createRenewalRecord(stand, {
        stage: "UNCONFIRMED",
        failureCode: "NO_ANSWER",
        ageMs: MS_PER_HOUR / 2,
      }),
    }),
  ],
];

describe("a due renewal without a password beside another payment", () => {
  it.each(IN_THE_WAY)("waits for %s, and stops once it is gone", async (_name, put) => {
    const stand = await createDue();
    const before = await readRow(stand);
    const { purchase } = await put(stand);

    await runOf(stand);

    expect(withoutPause(await readRow(stand))).toEqual(withoutPause(before));
    expect(await listOwedKinds(stand.buyer.id)).toEqual([]);
    expect(observers.linesOf(LINE)).toEqual([]);
    expect(countCharges(stand)).toBe(0);

    await cleanupRaw.purchase.update({ where: { id: purchase.id }, data: { stage: "CLOSED" } });
    stand.clock.advance(MS_PER_DAY + MS_PER_HOUR);
    await runOf(stand);

    await expectStopped(stand);
  });

  it("is not touched at the old end when a second purchase moved it, and stops at the new one", async () => {
    const stand = await createDue();
    const { id } = await readRow(stand);
    const currentPeriodEnd = after(stand.clock.now(), 28 * MS_PER_DAY);

    await cleanupRaw.subscription.update({ where: { id }, data: { currentPeriodEnd } });

    const moved = await readRow(stand);

    await runOf(stand);

    expect(await readRow(stand)).toEqual(moved);
    expect(await listOwedKinds(stand.buyer.id)).toEqual([]);

    stand.clock.set(currentPeriodEnd);
    await runOf(stand);

    await expectStopped(stand);
    expect(await readRow(stand)).toMatchObject({ endedAt: currentPeriodEnd });
  });
});

describe("a due renewal without a password that has a reason of its own to stop", () => {
  it("brings the letter of the closed program and not the one of the password", async () => {
    const stand = await createDue();

    await archiveSoldPlan(stand);
    await runOf(stand);

    expect(await listOwedKinds(stand.buyer.id)).toEqual(["PROGRAM_CLOSED"]);
    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED", autoRenew: false });
    expect(observers.linesOf(LINE)).toEqual([]);
    expect(stand.payment.calls).toEqual([]);
  });

  it("brings no letter to an athlete who is deleted", async () => {
    const stand = await createDue();

    await cleanupRaw.user.update({
      where: { id: stand.buyer.id },
      data: { deletedAt: after(stand.clock.now(), -MS_PER_DAY) },
    });
    await runOf(stand);

    expect(await listOwedKinds(stand.buyer.id)).toEqual([]);
    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED", autoRenew: false });
    expect(await listRenewals(stand)).toEqual([]);
    expect(observers.linesOf(LINE)).toEqual([]);
    expect(stand.payment.calls).toEqual([]);
  });
});
