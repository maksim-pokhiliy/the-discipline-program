import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { createFakeEmail } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import { takePasswordAway } from "../../test/no-password-fixtures";
import { cleanupOrderFixtures } from "../../test/order-fixtures";
import { keysSentBy } from "../../test/owed-email-fixtures";
import { listOwedEmails, listOwedKinds } from "../../test/owed-email-reads";
import {
  createNewcomer,
  ENDS_AT,
  REMINDER,
  reminderKeyOf,
} from "../../test/password-reminder-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  PURCHASE_NOW,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";
import { createBoughtDays, runAt } from "../../test/upcoming-end-fixtures";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const remindOfDays = async (base: PurchaseStand, days: number, startsAt: Date, endsAt: Date) => {
  const { stand } = await createBoughtDays(ids, base, { days, startsAt, endsAt, isRenewing: true });

  await takePasswordAway(stand.buyer.id);

  for (const hoursLeft of [72, 71, 1]) {
    await runAt(stand, after(endsAt, -hoursLeft * MS_PER_HOUR));
  }

  return listOwedKinds(stand.buyer.id);
};

describe("the reminder and the length of the bought period", () => {
  it("comes for four days and a week, and is left out for one day and three", async () => {
    const base = await createPurchaseStand(ids);
    const startsAt = after(PURCHASE_NOW, MS_PER_DAY);
    const endOf = (days: number) => after(startsAt, days * MS_PER_DAY);

    expect({
      four: await remindOfDays(base, 4, startsAt, endOf(4)),
      week: await remindOfDays(base, 7, startsAt, endOf(7)),
      one: await remindOfDays(base, 1, startsAt, endOf(1)),
      three: await remindOfDays(base, 3, startsAt, endOf(3)),
    }).toEqual({ four: [REMINDER], week: [REMINDER], one: [], three: [] });
  });

  it("is left out for three days that the autumn change of the clock makes longer", async () => {
    const base = await createPurchaseStand(ids);
    const startsAt = new Date("2027-10-30T07:00:00.000Z");

    expect({
      four: await remindOfDays(base, 4, startsAt, new Date("2027-11-03T08:00:00.000Z")),
      three: await remindOfDays(base, 3, startsAt, new Date("2027-11-02T08:00:00.000Z")),
    }).toEqual({ four: [REMINDER], three: [] });
  });

  it("comes for an end that no payment names", async () => {
    const { stand, subscription } = await createNewcomer(ids);
    const currentPeriodEnd = after(ENDS_AT, MS_PER_HOUR);

    await cleanupRaw.subscription.update({
      where: { id: subscription.id },
      data: { currentPeriodEnd },
    });

    const mail = createFakeEmail();

    await runAt(stand, after(currentPeriodEnd, -MS_PER_DAY), mail);

    expect(keysSentBy(mail)).toEqual([reminderKeyOf(subscription.id, currentPeriodEnd)]);
  });
});

describe("the last three days of a period over a change of the clock", () => {
  it.each([
    {
      change: "spring, 71 hours",
      toldAt: new Date("2027-03-26T13:00:00.000Z"),
      endsAt: new Date("2027-03-29T12:00:00.000Z"),
      lapsesAt: new Date("2027-03-29T12:00:00.000Z"),
    },
    {
      change: "autumn, 73 hours",
      toldAt: new Date("2027-10-29T11:00:00.000Z"),
      endsAt: new Date("2027-11-01T12:00:00.000Z"),
      lapsesAt: new Date("2027-11-01T11:00:00.000Z"),
    },
  ])("bring the reminder from three Kyiv days before the end: $change", async (period) => {
    const { toldAt, endsAt, lapsesAt } = period;
    const { stand } = await createNewcomer(ids, { endsAt });
    const sooner = await runAt(stand, after(toldAt, -1));
    const inTime = await runAt(stand, toldAt);

    expect([sooner.reminders, inTime.reminders]).toEqual([0, 1]);
    expect(await listOwedEmails(stand.buyer.id)).toMatchObject([
      { kind: REMINDER, createdAt: toldAt, lapsesAt },
    ]);
  });
});
