import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PaymentsUnavailableError } from "@repo/errors";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestSubscription,
} from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  createNeighbour,
  DECLINED_BY_BANK,
  errorEventsOf,
  listRenewals,
  readRow,
  runOf,
  withoutPause,
} from "../../test/billing-run-fixtures";
import { createFakeEmail } from "../../test/fake-email";
import { failInvoice, payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  createPurchaseStand,
  MS_PER_DAY,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { after, createSubscriber } from "../../test/renewal-fixtures";

import { type BillingRunReport, createBillingRunApi } from "./billing-run";

const EMPTY_LIST = { done: 0, failed: 0, stoppedBy: null };
const EMPTY_REPORT: BillingRunReport = {
  isPaymentsAvailable: true,
  stopped: 0,
  ended: 0,
  questions: EMPTY_LIST,
  charges: { ...EMPTY_LIST, paid: 0, declined: 0, notTaken: 0, unanswered: 0, notCharged: 0 },
  refundChecks: EMPTY_LIST,
  orders: EMPTY_LIST,
  notices: 0,
  reminders: 0,
  emails: EMPTY_LIST,
};

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const createGrant = async (stand: PurchaseStand, endsAt: Date) =>
  createTestSubscription(stand.buyer.id, stand.onSale.product.id, {
    currentPeriodStart: after(PURCHASE_NOW, -MS_PER_DAY),
    currentPeriodEnd: endsAt,
  });

const createEndedAndDeleted = async (stand: PurchaseStand) => {
  const ended = await createNeighbour(ids, stand, {
    subscription: { autoRenew: false, cardToken: null },
  });
  const deleted = await createNeighbour(ids, stand, { form: "running" });

  await cleanupRaw.user.update({
    where: { id: deleted.buyer.id },
    data: { deletedAt: PURCHASE_NOW },
  });

  return { ended, deleted };
};

const expectEndedAndStopped = async ({
  ended,
  deleted,
}: Awaited<ReturnType<typeof createEndedAndDeleted>>): Promise<void> => {
  expect(await readRow(ended)).toMatchObject({ status: "EXPIRED", endedAt: PURCHASE_NOW });
  expect(await readRow(deleted)).toMatchObject({ autoRenew: false, cardToken: null });
};

const leavesOf = (value: unknown): unknown[] =>
  typeof value === "object" && value !== null ? Object.values(value).flatMap(leavesOf) : [value];

const isCount = (leaf: unknown): boolean =>
  leaf === null || typeof leaf === "number" || typeof leaf === "boolean";

describe("a run with nothing due", () => {
  it("makes no call to Monobank and counts nothing", async () => {
    const stand = await createPurchaseStand(ids);
    const grant = await createGrant(stand, after(PURCHASE_NOW, MS_PER_DAY));

    expect(await runOf(stand)).toEqual(EMPTY_REPORT);
    expect(stand.payment.calls).toEqual([]);
    expect(await readRow(stand)).toEqual(grant);
    expect(errorEventsOf(observers)).toEqual([]);
  });
});

describe("a run with work of every kind", () => {
  const runEverything = async () => {
    const { stand: paid } = await createSubscriber(ids);
    const declined = await createNeighbour(ids, paid);
    const others = await createEndedAndDeleted(paid);

    paid.payment.hooks.onCharge = async (invoice) =>
      invoice.input.basketLine.code === paid.onSale.product.id
        ? payInvoice(invoice, paid.clock.now())
        : failInvoice(invoice, paid.clock.now(), DECLINED_BY_BANK);

    return { paid, declined, others, report: await runOf(paid) };
  };

  it("counts what it did and leaves every row where its rule puts it", async () => {
    const { paid, declined, others, report } = await runEverything();

    expect(report).toMatchObject({
      isPaymentsAvailable: true,
      stopped: 1,
      ended: 1,
      charges: { paid: 1, declined: 1, notTaken: 0, unanswered: 0, failed: 0, stoppedBy: null },
    });
    expect(await readRow(paid)).toMatchObject({ status: "ACTIVE", nextChargeAt: null });
    expect(await readRow(declined)).toMatchObject({ status: "PAST_DUE" });
    await expectEndedAndStopped(others);
  });

  it("writes one line at its end, and the line and the answer hold counts only", async () => {
    const { report } = await runEverything();
    const lines = observers.linesOf("billing.run.completed");

    expect(lines).toMatchObject([{ level: "info" }]);
    expect(leavesOf(report).filter((leaf) => !isCount(leaf))).toEqual([]);
    expect(leavesOf(lines[0]?.data).filter((leaf) => !isCount(leaf))).toEqual([]);
    expect(leavesOf(lines[0]?.data)).not.toEqual([]);
  });
});

describe("a run on a server without the payment variables", () => {
  const runUnpaid = ({ clock }: PurchaseStand) =>
    createBillingRunApi({
      getPayment: () => {
        throw new PaymentsUnavailableError();
      },
      sendEmail: createFakeEmail().sendEmail,
      now: clock.now,
    }).run();

  it("ends what is due to end, charges nothing, opens no grace and says so once", async () => {
    const { stand: due, subscription } = await createSubscriber(ids);
    const others = await createEndedAndDeleted(due);

    expect(await runUnpaid(due)).toMatchObject({
      isPaymentsAvailable: false,
      stopped: 1,
      ended: 1,
      charges: { paid: 0, declined: 0 },
    });
    await expectEndedAndStopped(others);
    expect(withoutPause(await readRow(due))).toEqual(withoutPause(subscription));
    expect(await listRenewals(due)).toEqual([]);
    expect(errorEventsOf(observers)).toEqual(["billing.run.payments_unavailable"]);
  });

  it("reports no error when no charge was due", async () => {
    const stand = await createPurchaseStand(ids);

    await createGrant(stand, PURCHASE_NOW);

    expect(await runUnpaid(stand)).toMatchObject({ isPaymentsAvailable: false, ended: 1 });
    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED", endedAt: PURCHASE_NOW });
    expect(errorEventsOf(observers)).toEqual([]);
  });
});
