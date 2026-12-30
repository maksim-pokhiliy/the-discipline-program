import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "../../db/client";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import {
  countCharges,
  DECLINED_BY_BANK,
  errorOfReply,
  failReads,
  payCharges,
  readRow,
  runOf,
} from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  createClosedCharges,
  createConfirmationPage,
  createInGrace,
  createOwnRecord,
  GRACE_ENDS_AT,
  PROCESSING_409,
  REPEAT_AT,
  retryOutcome,
} from "../../test/own-charge-fixtures";
import { createInvoicedPurchase } from "../../test/payment-fixtures";
import { MS_PER_HOUR, MS_PER_MINUTE, type PurchaseStand } from "../../test/purchase-stand";
import { after, REPEAT_MS } from "../../test/renewal-fixtures";
import {
  createPlanOnSale,
  createProductOnSale,
  readPurchase,
} from "../../test/storefront-fixtures";

import { countDeclinedAttempts } from "./own-charge-rules";
import { createBillingSubscriptionApi } from "./subscription";

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const isRetryOffered = async ({ buyer, clock }: PurchaseStand): Promise<boolean | undefined> => {
  const { subscriptions } = await createBillingSubscriptionApi({ now: clock.now }).list(buyer.id);

  return subscriptions[0]?.canRetryCharge;
};

const refusedFor = (reason: string) => ({
  kind: "refused",
  statusCode: 409,
  code: "ALREADY_EXISTS",
  details: { reason },
});

const archivePlans = ({ onSale }: PurchaseStand) =>
  cleanupRaw.trainingPlan.updateMany({
    where: { id: { in: onSale.plans.map(({ id }) => id) } },
    data: { status: "ARCHIVED" },
  });

const openNewCardPage = (stand: PurchaseStand) =>
  createInvoicedPurchase(stand, {
    autoRenew: true,
    kind: "PAY_NOW",
    expiresAt: after(stand.clock.now(), MS_PER_HOUR),
  });

describe("the count of declined attempts", () => {
  it("holds an open page from its stored end on", async () => {
    const { stand, subscription } = await createInGrace(ids);

    await createClosedCharges(stand, [DECLINED_BY_BANK]);

    const { purchase } = await createConfirmationPage(stand, { endsInMs: MS_PER_MINUTE });
    const countAt = (now: Date) => countDeclinedAttempts(prisma, subscription, now);

    expect(await countAt(after(purchase.expiresAt, -1))).toBe(1);
    expect(await countAt(purchase.expiresAt)).toBe(2);
  });
});

describe("a charge of another product beside an own attempt", () => {
  const sharing = async (stand: PurchaseStand): Promise<PurchaseStand> => ({
    ...stand,
    onSale: await createProductOnSale(ids, {
      plans: [...stand.onSale.plans, await createPlanOnSale(ids)],
    }),
  });

  it.each([
    ["a charge at the bank", (other: PurchaseStand) => createOwnRecord(other, "CLAIMED")],
    [
      "a page that waits",
      (other: PurchaseStand) => createConfirmationPage(other, { endsInMs: MS_PER_MINUTE }),
    ],
  ])("holds it when the products share a program: %s", async (_name, put) => {
    const { stand } = await createInGrace(ids);

    payCharges(stand);
    await put(await sharing(stand));

    expect(await isRetryOffered(stand)).toBe(false);
    expect(await retryOutcome(stand)).toMatchObject(PROCESSING_409);
    expect(countCharges(stand)).toBe(0);
  });

  it("does not hold it when they share none", async () => {
    const { stand } = await createInGrace(ids);

    payCharges(stand);
    await createOwnRecord({ ...stand, onSale: await createProductOnSale(ids) }, "CLAIMED");

    expect(await isRetryOffered(stand)).toBe(true);
    expect(await retryOutcome(stand)).toMatchObject({ answer: { outcome: "PAID" } });
  });
});

describe("an own attempt in doubt beside an older doubt about a charge of the run", () => {
  it("leaves the row put off by a day and the run's charge told of", async () => {
    const { stand } = await createInGrace(ids);

    stand.clock.set(REPEAT_AT);

    const ofRun = await createOwnRecord(stand, "UNCONFIRMED", {
      startedBy: "RUN",
      ageMs: MS_PER_HOUR,
    });

    await createOwnRecord(stand, "UNCONFIRMED", { ageMs: MS_PER_MINUTE });
    payCharges(stand);
    await runOf(stand);

    expect(countCharges(stand)).toBe(0);
    expect((await readRow(stand)).nextChargeAt).toEqual(after(REPEAT_AT, REPEAT_MS));
    expect(observers.linesOf("billing.renewal.held")).toMatchObject([
      { data: { cause: "UNCONFIRMED_CHARGE", purchaseId: ofRun.id } },
    ]);
  });
});

describe("an own attempt that is refused", () => {
  it("settles an open page of a new card first, so that its payment is not hidden", async () => {
    const { stand } = await createInGrace(ids, { subscription: { cardToken: null } });
    const { purchase, invoice } = await openNewCardPage(stand);

    payInvoice(invoice, stand.clock.now());

    expect(await retryOutcome(stand)).toMatchObject(PROCESSING_409);
    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "PAID" });
    expect(await readRow(stand)).toMatchObject({ status: "ACTIVE" });
  });

  it("leaves an open page alone once the grace is over", async () => {
    const { stand } = await createInGrace(ids);

    stand.clock.set(GRACE_ENDS_AT);

    const { purchase } = await openNewCardPage(stand);

    expect(await retryOutcome(stand)).toMatchObject(refusedFor("NOT_IN_GRACE"));
    expect(await readPurchase(purchase.id)).toMatchObject({ stage: "OPEN" });
    expect(stand.payment.countCalls("removePurchase")).toBe(0);
  });

  it("names the closed program and not the missing card", async () => {
    const { stand } = await createInGrace(ids, { subscription: { cardToken: null } });

    await archivePlans(stand);

    expect(await retryOutcome(stand)).toMatchObject(refusedFor("CLOSED_FOR_GOOD"));
  });

  it("does not hand back a page that waits for a closed program", async () => {
    const { stand } = await createInGrace(ids);

    await createConfirmationPage(stand, { endsInMs: MS_PER_MINUTE });
    await archivePlans(stand);

    expect(await isRetryOffered(stand)).toBe(false);
    expect(await retryOutcome(stand)).toMatchObject(refusedFor("CLOSED_FOR_GOOD"));
  });

  it("charges nothing for a deleted athlete", async () => {
    const { stand } = await createInGrace(ids);

    payCharges(stand);
    await cleanupRaw.user.update({
      where: { id: stand.buyer.id },
      data: { deletedAt: stand.clock.now() },
    });

    expect(await retryOutcome(stand)).toMatchObject(refusedFor("CLOSED_FOR_GOOD"));
    expect(countCharges(stand)).toBe(0);
  });

  it.each([401, 403])(
    "says that payments are unavailable when the bank answers %i about a page in the way",
    async (status) => {
      const { stand } = await createInGrace(ids);

      await openNewCardPage(stand);
      payCharges(stand);
      failReads(stand, await errorOfReply(status));

      expect(await retryOutcome(stand)).toMatchObject({
        kind: "refused",
        statusCode: 503,
        code: "PAYMENTS_UNAVAILABLE",
      });
      expect(countCharges(stand)).toBe(0);
    },
  );
});
