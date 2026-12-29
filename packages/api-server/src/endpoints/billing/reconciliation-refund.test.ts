import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { failReads, payCharges, readRow, renew, runOf } from "../../test/billing-run-fixtures";
import { refundInvoice } from "../../test/fake-payment";
import {
  createAppliedPayment,
  createAppliedPurchase,
  listTransactions,
} from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  MS_PER_MINUTE,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { after, createSubscriber, PERIOD_END } from "../../test/renewal-fixtures";
import { listPurchases } from "../../test/storefront-fixtures";

const MINUTE_SHORT_OF_23_HOURS = 23 * MS_PER_HOUR - MS_PER_MINUTE;
const CHECKS_A_RUN = 50;
const PART_CENTS = 10_000;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const countReads = ({ payment }: PurchaseStand): number => payment.countCalls("fetchPurchase");

const createPaidWeek = async (stand: PurchaseStand) =>
  createAppliedPurchase(stand, {
    period: {
      paidAt: PERIOD_END,
      periodStart: PERIOD_END,
      periodEnd: after(PERIOD_END, 7 * MS_PER_DAY),
    },
    purchase: { deliveredAt: PERIOD_END },
  });

describe("a refund that no message told of", () => {
  it("takes the running period back when it is full", async () => {
    const { stand, invoice } = await createSubscriber(ids, { form: "running" });
    const refundedAt = stand.clock.now();

    refundInvoice(invoice, refundedAt);
    stand.clock.advance(MS_PER_MINUTE);
    await runOf(stand);

    expect(await readRow(stand)).toMatchObject({
      status: "EXPIRED",
      autoRenew: false,
      currentPeriodEnd: stand.clock.now(),
      cardToken: null,
    });
    expect((await listTransactions(stand.buyer.id)).at(-1)).toMatchObject({
      kind: "REFUND",
      amountCents: stand.onSale.price.amountCents,
      paidAt: refundedAt,
    });
  });

  it("is only recorded when it is partial", async () => {
    const { stand, invoice } = await createSubscriber(ids, { form: "running" });
    const before = await readRow(stand);

    refundInvoice(invoice, stand.clock.now(), PART_CENTS);
    stand.clock.advance(MS_PER_MINUTE);
    await runOf(stand);

    expect((await listTransactions(stand.buyer.id)).at(-1)).toMatchObject({
      kind: "REFUND",
      amountCents: PART_CENTS,
    });
    expect(await readRow(stand)).toEqual(before);
  });

  it("is found for the period of a renewal too", async () => {
    const { stand } = await createSubscriber(ids);

    payCharges(stand);

    expect(await renew(stand)).toEqual({ kind: "PAID" });

    const renewal = (await listPurchases(stand.buyer.id)).find(({ kind }) => kind === "RENEWAL");

    stand.clock.advance(MS_PER_DAY);
    refundInvoice(stand.payment.invoiceFor(renewal?.id ?? ""), stand.clock.now());
    await runOf(stand);

    expect(await readRow(stand)).toMatchObject({ status: "EXPIRED", autoRenew: false });
  });
});

describe("the check of a paid invoice", () => {
  it("is made once in 23 hours while the period runs, and not after it", async () => {
    const stand = await createPurchaseStand(ids);

    await createPaidWeek(stand);
    await runOf(stand);
    expect(countReads(stand)).toBe(1);

    stand.clock.advance(MINUTE_SHORT_OF_23_HOURS);
    await runOf(stand);
    expect(countReads(stand)).toBe(1);

    stand.clock.advance(2 * MS_PER_MINUTE);
    await runOf(stand);
    expect(countReads(stand)).toBe(2);

    stand.clock.set(after(PERIOD_END, 7 * MS_PER_DAY));
    await runOf(stand);
    expect(countReads(stand)).toBe(2);
  });

  it("covers 50 invoices a run and takes the rest in the next one", async () => {
    const stand = await createPurchaseStand(ids);
    const { subscription } = await createPaidWeek(stand);

    for (let count = 0; count < CHECKS_A_RUN; count++) {
      await createAppliedPayment(
        stand,
        subscription.id,
        {
          paidAt: PERIOD_END,
          periodStart: PERIOD_END,
          periodEnd: after(PERIOD_END, 7 * MS_PER_DAY),
        },
        { deliveredAt: PERIOD_END },
      );
    }

    await runOf(stand);
    expect(countReads(stand)).toBe(CHECKS_A_RUN);

    stand.clock.advance(MS_PER_HOUR);
    await runOf(stand);
    expect(countReads(stand)).toBe(CHECKS_A_RUN + 1);
    expect(new Set(stand.payment.calls.map(({ subject }) => subject)).size).toBe(CHECKS_A_RUN + 1);
  });

  it("stops at an outage", async () => {
    const stand = await createPurchaseStand(ids);

    await createPaidWeek(stand);
    await createPaidWeek({ ...stand, ...(await createPurchaseStand(ids)), payment: stand.payment });
    failReads(stand, new TimeoutError());

    expect((await runOf(stand)).refundChecks).toMatchObject({ stoppedBy: "OUTAGE" });
    expect(countReads(stand)).toBe(1);
  });
});
