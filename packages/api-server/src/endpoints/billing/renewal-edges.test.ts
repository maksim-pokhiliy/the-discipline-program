import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { TimeoutError } from "@repo/errors";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  errorEventsOf,
  listRenewals,
  payCharges,
  readRow,
  renew,
} from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { createAppliedPayment, storedCardOf } from "../../test/payment-fixtures";
import { MS_PER_DAY, MS_PER_HOUR } from "../../test/purchase-stand";
import {
  after,
  createRenewalRecord,
  createSubscriber,
  PERIOD_END,
} from "../../test/renewal-fixtures";

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

describe("the reply to a charge", () => {
  it("is read and not declined when it carries a challenge for a payment that succeeded", async () => {
    const { stand } = await createSubscriber(ids);

    stand.payment.hooks.onCharge = async (invoice) => {
      payInvoice(invoice, stand.clock.now());

      return { challengeUrl: "https://bank.example.test/3ds" };
    };

    expect(await renew(stand)).toEqual({ kind: "PAID" });
    expect(await listRenewals(stand)).toMatchObject([{ stage: "PAID", failureCode: null }]);
  });

  it("is paid when it is lost and a message told of the payment first", async () => {
    const { stand } = await createSubscriber(ids);

    stand.payment.hooks.onCharge = async (invoice) => {
      payInvoice(invoice, stand.clock.now());
      await stand.webhook.receive(stand.payment.tell(invoice));

      throw new TimeoutError("monobank did not answer in time");
    };

    expect(await renew(stand)).toEqual({ kind: "PAID" });
    expect(await listRenewals(stand)).toMatchObject([{ stage: "PAID" }]);
  });

  it("is left to a person with one error when the invoice has another amount", async () => {
    const { stand } = await createSubscriber(ids);

    stand.payment.hooks.onCharge = async (invoice) => {
      payInvoice(invoice, stand.clock.now());
      invoice.facts = { ...invoice.facts, amountCents: 1 };
    };

    expect(await renew(stand)).toEqual({ kind: "UNANSWERED" });
    expect(await listRenewals(stand)).toMatchObject([
      { stage: "UNCONFIRMED", failureCode: "MISMATCH" },
    ]);
    expect(await readRow(stand)).toMatchObject({ status: "ACTIVE", currentPeriodEnd: PERIOD_END });
    expect(errorEventsOf(observers)).toEqual(["billing.webhook.mismatch"]);
  });
});

describe("a due row without a card", () => {
  const withoutCard = { subscription: { cardToken: null } };

  it("takes the card of its auto-renewing purchase although a one-off one was paid since", async () => {
    const { stand, subscription, invoice, transaction } = await createSubscriber(ids, withoutCard);
    const paidAt = after(PERIOD_END, -MS_PER_DAY);

    await createAppliedPayment(
      stand,
      subscription.id,
      { paidAt, periodStart: paidAt, periodEnd: PERIOD_END },
      { kind: "EXTENSION", deliveredAt: paidAt },
    );
    payInvoice(invoice, transaction.paidAt ?? PERIOD_END, storedCardOf(stand.buyer.id));
    payCharges(stand);

    expect(await renew(stand)).toEqual({ kind: "PAID" });
    expect(countCharges(stand)).toBe(1);
  });

  it("is held and not declined when nobody holds its sold terms either", async () => {
    const { stand } = await createSubscriber(ids, {
      subscription: { cardToken: null, autoRenew: true },
      purchase: { autoRenew: false },
    });

    expect(await renew(stand)).toEqual({ kind: "NOT_CHARGED", reason: "HELD" });
    expect(await readRow(stand)).toMatchObject({ status: "ACTIVE", graceEndsAt: null });
    expect(errorEventsOf(observers)).toEqual(["billing.renewal.held"]);
  });
});

describe("a due row whose program is closed for good", () => {
  it("does not end while its earlier charge has no outcome", async () => {
    const { stand, subscription } = await createSubscriber(ids);

    await createRenewalRecord(stand, { ageMs: MS_PER_HOUR });
    await cleanupRaw.product.update({
      where: { id: stand.onSale.product.id },
      data: { deletedAt: PERIOD_END },
    });

    expect(await renew(stand)).toEqual({ kind: "NOT_CHARGED", reason: "IN_THE_WAY" });
    expect(await readRow(stand)).toMatchObject({
      status: "ACTIVE",
      autoRenew: true,
      cardToken: subscription.cardToken,
    });
  });

  it("is charged when the coach took the athlete back into his copy by hand", async () => {
    const { stand, enrollments } = await createSubscriber(ids, { onSale: { delivery: "COPY" } });
    const [first] = enrollments;

    if (first === undefined) {
      throw new Error("the subscriber has no copy");
    }

    await cleanupRaw.planEnrollment.update({
      where: { id: first.id },
      data: {
        status: "REMOVED",
        deletedAt: PERIOD_END,
        createdAt: after(first.createdAt, -MS_PER_DAY),
      },
    });
    await cleanupRaw.planEnrollment.create({
      data: {
        planId: first.planId,
        athleteId: first.athleteId,
        enrolledById: first.enrolledById,
        boardedAt: first.boardedAt,
      },
    });
    payCharges(stand);

    expect(await renew(stand)).toEqual({ kind: "PAID" });
  });
});
