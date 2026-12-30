import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  DECLINED_BY_BANK,
  errorEventsOf,
  errorOfReply,
  listRenewalPayments,
  payCharges,
  readRow,
  runHourly,
  runOf,
} from "../../test/billing-run-fixtures";
import { failInvoice, type LedgerInvoice, payInvoice } from "../../test/fake-payment";
import { listOwedKinds } from "../../test/owed-email-reads";
import {
  createConfirmationPage,
  createInGrace,
  GRACE_OPENED_AT,
  isAthleteLockFree,
  PAID_ONWARDS_TO,
  periodOf,
  REPEAT_AT,
  withoutUpdatedAt,
} from "../../test/own-charge-fixtures";
import { MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";
import { readPurchase } from "../../test/storefront-fixtures";

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

type Removal = (invoice: LedgerInvoice) => Promise<void>;

const REMOVALS: [name: string, remove: Removal][] = [
  [
    "ends it",
    async (invoice) => {
      invoice.status = "EXPIRED";
    },
  ],
  ["leaves it waiting", async () => undefined],
  [
    "is refused",
    async () => {
      throw await errorOfReply(400);
    },
  ],
  [
    "gets no answer",
    async () => {
      throw new TimeoutError("monobank did not answer in time");
    },
  ],
];

const createPageAtItsEnd = async () => {
  const { stand } = await createInGrace(ids);
  const page = await createConfirmationPage(stand);
  const locks: (boolean | undefined)[] = [];

  const removeWith = (remove: Removal): void => {
    stand.payment.hooks.onRemove = async (invoice) => {
      locks.push(await isAthleteLockFree(stand));
      await remove(invoice);
    };
  };

  return { stand, page, locks, removeWith, rowBefore: await readRow(stand) };
};

const expectPaidOnce = async (stand: PurchaseStand): Promise<void> => {
  expect((await listRenewalPayments(stand)).map(periodOf)).toEqual([
    { periodStart: GRACE_OPENED_AT, periodEnd: PAID_ONWARDS_TO },
  ]);
  expect(await readRow(stand)).toMatchObject({
    status: "ACTIVE",
    currentPeriodEnd: PAID_ONWARDS_TO,
    graceEndsAt: null,
    nextChargeAt: null,
  });
};

describe("a confirmation page whose hour is over", () => {
  it.each(REMOVALS)("is closed without an error when its removal %s", async (_name, remove) => {
    const { stand, page, locks, removeWith, rowBefore } = await createPageAtItsEnd();

    removeWith(remove);
    await runOf(stand);

    expect(await readPurchase(page.purchase.id)).toMatchObject({
      stage: "CLOSED",
      failureCode: "CHALLENGE",
    });
    expect(locks).toEqual([true]);
    expect(errorEventsOf(observers)).toEqual([]);
    expect(withoutUpdatedAt(await readRow(stand))).toEqual(withoutUpdatedAt(rowBefore));
    expect(await listOwedKinds(stand.buyer.id)).toEqual([]);
  });

  it("is removed by one run and not by the next ones", async () => {
    const { stand, removeWith, locks } = await createPageAtItsEnd();

    removeWith(async () => undefined);
    await runHourly(stand, 4);

    expect(locks).toHaveLength(1);
  });

  it("is closed as declined when the bank tells that the card was", async () => {
    const { stand, page, locks, removeWith, rowBefore } = await createPageAtItsEnd();

    removeWith(async (invoice) => failInvoice(invoice, stand.clock.now(), DECLINED_BY_BANK));
    await runOf(stand);

    expect(locks).toEqual([true]);
    expect(await readPurchase(page.purchase.id)).toMatchObject({ stage: "CLOSED" });
    expect(errorEventsOf(observers)).toEqual([]);
    expect(withoutUpdatedAt(await readRow(stand))).toEqual(withoutUpdatedAt(rowBefore));
  });

  it.each<[string, Removal | null]>([
    ["in its last minute without a message", null],
    [
      "while it is being removed",
      async (invoice) => payInvoice(invoice, after(GRACE_OPENED_AT, 2 * 60 * MS_PER_MINUTE)),
    ],
  ])("is applied once and nothing is charged when it was paid %s", async (_name, remove) => {
    const { stand, page, removeWith } = await createPageAtItsEnd();

    stand.clock.set(REPEAT_AT);
    payCharges(stand);

    if (remove === null) {
      payInvoice(page.invoice, after(page.purchase.expiresAt, -MS_PER_MINUTE));
    } else {
      removeWith(remove);
    }

    await runOf(stand);

    expect(await readPurchase(page.purchase.id)).toMatchObject({ stage: "PAID" });
    expect(countCharges(stand)).toBe(0);
    await expectPaidOnce(stand);
  });
});

describe("a confirmation page that the bank ended within its hour", () => {
  it("is closed as not confirmed and without an error", async () => {
    const { stand } = await createInGrace(ids);
    const { purchase, invoice } = await createConfirmationPage(stand, {
      endsInMs: 30 * MS_PER_MINUTE,
    });

    invoice.status = "EXPIRED";
    await runOf(stand);

    expect(await readPurchase(purchase.id)).toMatchObject({
      stage: "CLOSED",
      failureCode: "CHALLENGE",
    });
    expect(errorEventsOf(observers)).toEqual([]);
  });
});

describe("two runs at once at the end of a page", () => {
  it("make one automatic repeat between them", async () => {
    const { stand, page } = await createPageAtItsEnd();

    stand.clock.set(REPEAT_AT);
    payCharges(stand);
    await Promise.all([runOf(stand), runOf(stand)]);

    expect(await readPurchase(page.purchase.id)).toMatchObject({
      stage: "CLOSED",
      failureCode: "CHALLENGE",
    });
    expect(countCharges(stand)).toBe(1);
    await expectPaidOnce(stand);
    expect(errorEventsOf(observers)).toEqual([]);
  });
});
