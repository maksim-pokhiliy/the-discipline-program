import { type Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTrackedBuyer,
} from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { countCharges, payCharges, readRow, runOf } from "../../test/billing-run-fixtures";
import { type Outcome, outcomeOf } from "../../test/concurrency";
import { cleanupRaw } from "../../test/helpers";
import { listOwedKinds } from "../../test/owed-email-reads";
import {
  createInGrace,
  createOwnRecord,
  GRACE_ENDS_AT,
  PROCESSING_409,
  REPEAT_AT,
  retry,
  retryOutcome,
} from "../../test/own-charge-fixtures";
import { createInvoicedPurchase } from "../../test/payment-fixtures";
import {
  MS_PER_DAY,
  MS_PER_HOUR,
  MS_PER_SECOND,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { after, type Subscriber } from "../../test/renewal-fixtures";
import { listPurchases } from "../../test/storefront-fixtures";

import { createBillingRetryApi } from "./own-charge";

type Row = Prisma.SubscriptionUncheckedUpdateInput;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

const conflictFor = (reason: string) => ({
  kind: "refused",
  statusCode: 409,
  code: "ALREADY_EXISTS",
  details: { reason },
});

const expectRefusedUntouched = async (
  stand: PurchaseStand,
  refusal: object,
  ask: () => Promise<Outcome<unknown>> = () => retryOutcome(stand),
): Promise<void> => {
  const row = await readRow(stand);
  const purchases = await listPurchases(stand.buyer.id);
  const emails = await listOwedKinds(stand.buyer.id);

  payCharges(stand);

  const outcome = await ask();

  expect(outcome).toMatchObject(refusal);
  expect(countCharges(stand)).toBe(0);
  expect(await readRow(stand)).toEqual(row);
  expect(await listPurchases(stand.buyer.id)).toEqual(purchases);
  expect(await listOwedKinds(stand.buyer.id)).toEqual(emails);
};

const setRow = async ({ subscription: { id } }: Subscriber, data: Row): Promise<void> => {
  await cleanupRaw.subscription.update({ where: { id }, data });
};

const OUTSIDE_THE_GRACE: [name: string, row: Row][] = [
  ["a granted row", { provider: "MANUAL" }],
  ["a free row", { provider: "FREE" }],
  [
    "a row that was paid meanwhile",
    {
      status: "ACTIVE",
      graceEndsAt: null,
      nextChargeAt: null,
      currentPeriodEnd: after(PURCHASE_NOW, 28 * MS_PER_DAY),
    },
  ],
  ["a cancelled row", { status: "CANCELED", canceledAt: PURCHASE_NOW, cardToken: null }],
  ["an ended row", { status: "EXPIRED", endedAt: PURCHASE_NOW, cardToken: null }],
];

describe("an own attempt that is not his to make", () => {
  it("is refused as unknown for an id of nobody and for a row of another athlete", async () => {
    const { stand, subscription } = await createInGrace(ids);
    const stranger = await createTrackedBuyer(ids);
    const { retry: ask } = createBillingRetryApi({
      getPayment: () => stand.payment.port,
      now: stand.clock.now,
    });
    const unknown = { kind: "refused", statusCode: 404, code: "NOT_FOUND" };

    await expectRefusedUntouched(stand, unknown, () =>
      outcomeOf(ask(stranger.id, subscription.id)),
    );
    await expectRefusedUntouched(stand, unknown, () =>
      outcomeOf(ask(stand.buyer.id, "clz0000000000000000000000")),
    );
  });

  it.each(OUTSIDE_THE_GRACE)("is refused outside the grace: %s", async (_name, row) => {
    const subscriber = await createInGrace(ids);

    await setRow(subscriber, row);
    await expectRefusedUntouched(subscriber.stand, conflictFor("NOT_IN_GRACE"));
  });

  it("is refused at the hour the grace ends and taken a millisecond before it", async () => {
    const { stand } = await createInGrace(ids);

    stand.clock.set(GRACE_ENDS_AT);
    await expectRefusedUntouched(stand, conflictFor("NOT_IN_GRACE"));

    stand.clock.set(after(GRACE_ENDS_AT, -1));
    expect(await retry(stand)).toEqual({ outcome: "PAID" });
  });

  it("is refused without a card", async () => {
    const { stand } = await createInGrace(ids, { subscription: { cardToken: null } });

    await expectRefusedUntouched(stand, conflictFor("NO_CARD"));
  });

  it("is refused without a paid auto-renewing purchase", async () => {
    const { stand } = await createInGrace(ids, { purchase: { autoRenew: false } });

    await expectRefusedUntouched(stand, conflictFor("NO_SOLD_TERMS"));
  });
});

const planIdOf = ({ onSale }: PurchaseStand): string => onSale.plans[0]?.id ?? "";

const CLOSED: [name: string, close: (stand: PurchaseStand) => Promise<unknown>][] = [
  [
    "its program is archived",
    (stand) =>
      cleanupRaw.trainingPlan.update({
        where: { id: planIdOf(stand) },
        data: { status: "ARCHIVED" },
      }),
  ],
  [
    "its product is deleted",
    ({ onSale }) =>
      cleanupRaw.product.update({
        where: { id: onSale.product.id },
        data: { deletedAt: PURCHASE_NOW },
      }),
  ],
  [
    "its product has no program left",
    ({ onSale }) => cleanupRaw.productPlan.deleteMany({ where: { productId: onSale.product.id } }),
  ],
  [
    "the coach removed the athlete",
    ({ buyer }) =>
      cleanupRaw.planEnrollment.updateMany({
        where: { athleteId: buyer.id },
        data: { status: "REMOVED" },
      }),
  ],
];

const setPlanStatus = (stand: PurchaseStand, status: "ACTIVE" | "ARCHIVED") =>
  cleanupRaw.trainingPlan.update({ where: { id: planIdOf(stand) }, data: { status } });

describe("an own attempt for what is closed for good", () => {
  it.each(CLOSED)("is refused when %s", async (_name, close) => {
    const { stand } = await createInGrace(ids);

    await close(stand);
    await expectRefusedUntouched(stand, conflictFor("CLOSED_FOR_GOOD"));
  });

  it("is refused for that and not for the card once the run has stopped the renewal", async () => {
    const { stand } = await createInGrace(ids);

    await setPlanStatus(stand, "ARCHIVED");
    stand.clock.set(REPEAT_AT);
    await runOf(stand);
    expect(await readRow(stand)).toMatchObject({ status: "PAST_DUE", cardToken: null });

    await expectRefusedUntouched(stand, conflictFor("CLOSED_FOR_GOOD"));

    await setPlanStatus(stand, "ACTIVE");
    await expectRefusedUntouched(stand, conflictFor("CLOSED_FOR_GOOD"));
  });

  it("is taken for a personal copy whose template is archived", async () => {
    const { stand } = await createInGrace(ids, { onSale: { delivery: "COPY" } });

    await setPlanStatus(stand, "ARCHIVED");
    payCharges(stand);

    expect(await retry(stand)).toEqual({ outcome: "PAID" });
  });
});

const STANDING: [name: string, put: (stand: PurchaseStand) => Promise<unknown>][] = [
  ["a charge of the run", (stand) => createOwnRecord(stand, "CLAIMED", { startedBy: "RUN" })],
  [
    "a charge of before the mark",
    (stand) => createOwnRecord(stand, "CLAIMED", { startedBy: null }),
  ],
  ["another attempt", (stand) => createOwnRecord(stand, "CLAIMED")],
  [
    "an attempt that a person has to look at",
    (stand) => createOwnRecord(stand, "UNCONFIRMED", { ageMs: MS_PER_HOUR }),
  ],
  [
    "a charge of the run that a person has to look at",
    (stand) => createOwnRecord(stand, "UNCONFIRMED", { ageMs: MS_PER_HOUR, startedBy: "RUN" }),
  ],
];

describe("an own attempt beside another payment", () => {
  it.each(STANDING)("is told that a payment is in progress: %s", async (_name, put) => {
    const { stand } = await createInGrace(ids);

    await put(stand);
    await expectRefusedUntouched(stand, PROCESSING_409);
  });

  it("is told that a page is being prepared while a new card's is created", async () => {
    const { stand } = await createInGrace(ids);

    await createInvoicedPurchase(stand, {
      stage: "CLAIMED",
      createdAt: after(PURCHASE_NOW, -MS_PER_SECOND),
    });
    await expectRefusedUntouched(stand, {
      kind: "refused",
      statusCode: 409,
      code: "PURCHASE_IN_PROGRESS",
    });
  });
});
