import { type PlanDelivery } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { payCharges, readRow } from "../../test/billing-run-fixtures";
import { cleanupRaw } from "../../test/helpers";
import { listOwedEmails, listOwedKinds } from "../../test/owed-email-reads";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  PURCHASE_NOW,
} from "../../test/purchase-stand";
import { after, createSubscriber, type RenewingOptions } from "../../test/renewal-fixtures";
import { createPlanOnSale } from "../../test/storefront-fixtures";
import {
  archiveProgram,
  archiveSoldPlan,
  changeEnrollment,
  changeGivenPlan,
  changeProduct,
  changeSoldPlan,
  createBoughtDays,
  IN_ELEVEN_DAYS,
  NOTICE_MS,
  type ProgramChange,
  runAt,
} from "../../test/upcoming-end-fixtures";

const PERIOD_ENDS_AT = IN_ELEVEN_DAYS;
const NOTICED_AT = after(PERIOD_ENDS_AT, -NOTICE_MS);
const DELETED = { deletedAt: after(PURCHASE_NOW, -MS_PER_DAY) };
const ARCHIVED = { status: "ARCHIVED" } as const;
const REMOVED = { status: "REMOVED" } as const;
const RUNNING = { form: "running", endsAt: PERIOD_ENDS_AT } as const;

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

type ProgramCase = [name: string, delivery: PlanDelivery, change: ProgramChange];

const CLOSED: ProgramCase[] = [
  ["the product is deleted", "JOIN", changeProduct(DELETED)],
  ["the product has no program", "JOIN", changeProduct({ plans: { deleteMany: {} } })],
  ["the plan he joined is archived", "JOIN", changeSoldPlan(ARCHIVED)],
  ["the plan he joined is deleted", "JOIN", changeSoldPlan(DELETED)],
  ["his copy is archived", "COPY", changeGivenPlan(ARCHIVED)],
  ["the coach removed him from the plan", "JOIN", changeEnrollment(REMOVED)],
  ["the coach removed him from his copy", "COPY", changeEnrollment(REMOVED)],
];

describe("a program that is closed for good", () => {
  it.each(CLOSED)("is told of three days before the end: %s", async (_name, delivery, change) => {
    const subscriber = await createSubscriber(ids, { ...RUNNING, onSale: { delivery } });
    const { stand } = subscriber;

    await change(subscriber);
    await runAt(stand, NOTICED_AT);

    expect(await listOwedEmails(stand.buyer.id)).toMatchObject([
      {
        kind: "PROGRAM_CLOSED",
        facts: { productTitle: stand.onSale.product.title, accessEndsAt: PERIOD_ENDS_AT },
      },
    ]);
    expect(await readRow(stand)).toMatchObject({ autoRenew: false, cardToken: null });
  });

  it("is told of when it is one of two", async () => {
    const plans = [await createPlanOnSale(ids), await createPlanOnSale(ids)];
    const subscriber = await createSubscriber(ids, { ...RUNNING, onSale: { plans } });

    await archiveProgram(subscriber);
    await runAt(subscriber.stand, NOTICED_AT);

    expect(await listOwedKinds(subscriber.stand.buyer.id)).toEqual(["PROGRAM_CLOSED"]);
  });
});

const GOES_ON: ProgramCase[] = [
  ["the template of his copy is archived", "COPY", changeSoldPlan(ARCHIVED)],
  ["the product is off sale", "JOIN", changeProduct({ isActive: false })],
  ["the coach paused him in the plan", "JOIN", changeEnrollment({ status: "PAUSED" })],
];

describe("a program that goes on", () => {
  it.each(GOES_ON)("brings the renewal and no notice: %s", async (_name, delivery, change) => {
    const subscriber = await createSubscriber(ids, { ...RUNNING, onSale: { delivery } });
    const { stand } = subscriber;

    payCharges(stand);
    await change(subscriber);
    await runAt(stand, NOTICED_AT);
    await runAt(stand, PERIOD_ENDS_AT);

    expect(await listOwedKinds(stand.buyer.id)).toEqual(["RENEWED"]);
  });
});

const lookAt = async (options: RenewingOptions, isDeleted = false) => {
  const subscriber = await createSubscriber(ids, { ...RUNNING, ...options });
  const { stand } = subscriber;

  await archiveProgram(subscriber);

  if (isDeleted) {
    await cleanupRaw.user.update({ where: { id: stand.buyer.id }, data: DELETED });
  }

  const { notices } = await runAt(stand, NOTICED_AT);

  return { notices, kinds: await listOwedKinds(stand.buyer.id) };
};

describe("a closed program that nobody has to be told of", () => {
  it("is that of a manual row, a free one, a cancelled one and a deleted athlete", async () => {
    const silent = { notices: 0, kinds: [] };

    expect({
      manual: await lookAt({ subscription: { provider: "MANUAL" } }),
      free: await lookAt({ subscription: { provider: "FREE" } }),
      cancelled: await lookAt({ form: "cancelled" }),
      deleted: await lookAt({}, true),
      paid: await lookAt({}),
    }).toEqual({
      manual: silent,
      free: silent,
      cancelled: silent,
      deleted: silent,
      paid: { notices: 1, kinds: ["PROGRAM_CLOSED"] },
    });
  });
});

const SHORT_PERIODS = [
  { days: 1, silentHours: [], toldHours: 23 },
  { days: 2, silentHours: [47, 25], toldHours: 23 },
  { days: 3, silentHours: [], toldHours: 71 },
];

describe("the notice of a short period", () => {
  it.each(SHORT_PERIODS)(
    "of $days days comes $toldHours hours before its end and not sooner",
    async ({ days, silentHours, toldHours }) => {
      const base = await createPurchaseStand(ids);
      const { stand } = await createBoughtDays(ids, base, {
        days,
        endsAt: PERIOD_ENDS_AT,
        isRenewing: true,
      });

      await archiveSoldPlan(stand);

      const kindsAt: Record<number, string[]> = {};

      for (const hours of [...silentHours, toldHours]) {
        await runAt(stand, after(PERIOD_ENDS_AT, -hours * MS_PER_HOUR));
        kindsAt[hours] = await listOwedKinds(stand.buyer.id);
      }

      expect(kindsAt).toEqual({
        ...Object.fromEntries(silentHours.map((hours) => [hours, []])),
        [toldHours]: ["PROGRAM_CLOSED"],
      });
    },
  );
});
