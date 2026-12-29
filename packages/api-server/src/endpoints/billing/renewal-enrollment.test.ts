import { type PlanDelivery, type PlanEnrollment, type Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  cleanupBillingFixtures,
  createBillingFixtureIds,
  createTestSubscribedEnrollment,
} from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { payCharges, renew } from "../../test/billing-run-fixtures";
import { payInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import { MS_PER_DAY, MS_PER_SECOND, PURCHASE_NOW } from "../../test/purchase-stand";
import {
  after,
  createSecondCover,
  createSubscriber,
  NEXT_PERIOD_END,
  type Subscriber,
} from "../../test/renewal-fixtures";
import { createPlanOnSale, readSubscription } from "../../test/storefront-fixtures";

import { createBillingSubscriptionApi } from "./subscription";

const DELIVERIES: PlanDelivery[] = ["JOIN", "COPY"];
const YESTERDAY = after(PURCHASE_NOW, -MS_PER_DAY);
const FOUR_WEEKS_AGO = after(PURCHASE_NOW, -28 * MS_PER_DAY);

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

type RowDates = Parameters<typeof createSecondCover>[2];

const ENDED: [name: string, dates: RowDates][] = [
  [
    "a row that has expired",
    { status: "EXPIRED", currentPeriodEnd: YESTERDAY, endedAt: YESTERDAY },
  ],
  [
    "a cancelled row past its period",
    { status: "CANCELED", currentPeriodEnd: YESTERDAY, canceledAt: FOUR_WEEKS_AGO },
  ],
  ["a row past its period that did not renew", { status: "ACTIVE", currentPeriodEnd: YESTERDAY }],
];

const OPEN_WITHOUT_RENEWAL: [name: string, dates: RowDates] = [
  "an open row that does not renew",
  { status: "ACTIVE", autoRenew: false },
];

const readEnrollment = (id: string): Promise<PlanEnrollment> =>
  cleanupRaw.planEnrollment.findUniqueOrThrow({ where: { id } });

const updateEnrollment = (
  id: string,
  data: Prisma.PlanEnrollmentUncheckedUpdateInput,
): Promise<PlanEnrollment> => cleanupRaw.planEnrollment.update({ where: { id }, data });

const createEnrolled = async (delivery: PlanDelivery) => {
  const subscriber = await createSubscriber(ids, { onSale: { delivery } });
  const [enrollment] = subscriber.enrollments;

  if (enrollment === undefined) {
    throw new Error("the subscriber was not enrolled");
  }

  return { ...subscriber, enrollment };
};

const hangOn = async (
  { stand, enrollment }: Pick<Subscriber, "stand"> & { enrollment: PlanEnrollment },
  delivery: PlanDelivery,
  dates: RowDates,
) => {
  const { subscription } = await createSecondCover(
    ids,
    stand,
    { currentPeriodStart: FOUR_WEEKS_AGO, ...dates },
    { delivery },
  );

  return updateEnrollment(enrollment.id, { subscriptionId: subscription.id });
};

const renewPaid = async ({ stand }: Pick<Subscriber, "stand">): Promise<void> => {
  payCharges(stand);

  expect(await renew(stand)).toEqual({ kind: "PAID" });
};

describe("the enrollment of a program when its renewal is paid", () => {
  it.each(
    DELIVERIES.flatMap((delivery) =>
      [...ENDED, OPEN_WITHOUT_RENEWAL].map(([name, dates]) => ({ delivery, name, dates })),
    ),
  )("moves to the renewed row from $name: $delivery", async ({ delivery, dates }) => {
    const enrolled = await createEnrolled(delivery);
    const hung = await hangOn(enrolled, delivery, dates);

    await renewPaid(enrolled);

    expect(await readEnrollment(hung.id)).toEqual({
      ...hung,
      subscriptionId: enrolled.subscription.id,
      updatedAt: expect.any(Date),
    });
  });

  it.each(DELIVERIES)("stays on another row that renews too: %s", async (delivery) => {
    const enrolled = await createEnrolled(delivery);
    const hung = await hangOn(enrolled, delivery, { autoRenew: true });

    await renewPaid(enrolled);

    expect(await readEnrollment(hung.id)).toEqual(hung);
  });

  it.each(DELIVERIES)("stays without a subscription: %s", async (delivery) => {
    const enrolled = await createEnrolled(delivery);
    const free = await updateEnrollment(enrolled.enrollment.id, { subscriptionId: null });

    await renewPaid(enrolled);

    expect(await readEnrollment(free.id)).toEqual(free);
  });
});

describe("the enrollment of a program when its renewal is cancelled during the call and paid", () => {
  it.each([
    ["moves from an open row that ends 1 ms earlier", -1, "renewed"],
    ["stays on an open row that ends at the same time", 0, "other"],
    ["stays on an open row that ends 1 ms later", 1, "other"],
  ] as const)("%s", async (_name, shiftMs, winner) => {
    const enrolled = await createEnrolled("JOIN");
    const { stand, subscription } = enrolled;
    const hung = await hangOn(enrolled, "JOIN", {
      autoRenew: false,
      currentPeriodEnd: after(NEXT_PERIOD_END, shiftMs),
    });

    stand.payment.hooks.onCharge = async (invoice) => {
      payInvoice(invoice, stand.clock.now());
      stand.clock.advance(MS_PER_SECOND);
      await createBillingSubscriptionApi({ now: stand.clock.now }).cancel(
        stand.buyer.id,
        subscription.id,
      );
    };

    expect(await renew(stand)).toEqual({ kind: "PAID" });
    expect(await readSubscription(subscription.id)).toMatchObject({
      status: "CANCELED",
      currentPeriodEnd: NEXT_PERIOD_END,
    });
    expect((await readEnrollment(hung.id)).subscriptionId).toBe(
      { renewed: subscription.id, other: hung.subscriptionId }[winner],
    );
  });
});

describe("an enrollment that is not of the renewed program", () => {
  it("stays on its ended row when its plan is of another product", async () => {
    const enrolled = await createEnrolled("JOIN");
    const { stand } = enrolled;
    const plan = await createPlanOnSale(ids);
    const other = await createSecondCover(
      ids,
      stand,
      { status: "EXPIRED", currentPeriodEnd: YESTERDAY, endedAt: YESTERDAY },
      { plans: [plan] },
    );
    const enrollment = await createTestSubscribedEnrollment(
      plan.id,
      stand.buyer.id,
      plan.creatorId,
      other.subscription.id,
    );

    await renewPaid(enrolled);

    expect(await readEnrollment(enrollment.id)).toEqual(enrollment);
  });

  it("stays on its ended row when it is of an older copy", async () => {
    const enrolled = await createEnrolled("COPY");
    const { stand } = enrolled;
    const newest = await hangOn(enrolled, "COPY", {
      status: "EXPIRED",
      currentPeriodEnd: YESTERDAY,
      endedAt: YESTERDAY,
    });
    const olderCopy = await createPlanOnSale(ids, { createdAt: new Date("2026-01-01T00:00:00Z") });
    const { id } = await createTestSubscribedEnrollment(
      olderCopy.id,
      stand.buyer.id,
      olderCopy.creatorId,
      newest.subscriptionId ?? "",
    );
    const older = await updateEnrollment(id, {
      copiedFromPlanId: newest.copiedFromPlanId,
      createdAt: new Date("2026-01-01T00:00:00Z"),
    });

    await renewPaid(enrolled);

    expect(await readEnrollment(newest.id)).toMatchObject({
      subscriptionId: enrolled.subscription.id,
    });
    expect(await readEnrollment(older.id)).toEqual(older);
  });
});
