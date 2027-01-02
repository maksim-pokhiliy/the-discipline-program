import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { observeBilling } from "../../test/billing-observers";
import { listRenewals, payCharges } from "../../test/billing-run-fixtures";
import { createFakeEmail, failedWith } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import { takePasswordAway } from "../../test/no-password-fixtures";
import { cleanupOrderFixtures, LINK_LIFE_MS, listLiveLinksOf } from "../../test/order-fixtures";
import { sendLetters } from "../../test/order-flows";
import { keysSentBy } from "../../test/owed-email-fixtures";
import { listOwedKinds } from "../../test/owed-email-reads";
import {
  addSubscription,
  atInstant,
  createNewcomer,
  createOtherNewcomer,
  ENDS_AT,
  listReminderKeys,
  listReminders,
  oweReminder,
  receiveReminder,
  REMINDED_AT,
  REMINDER,
  reminderKeyOf,
} from "../../test/password-reminder-fixtures";
import { createInvoicedPurchase } from "../../test/payment-fixtures";
import {
  createPurchaseStand,
  MS_PER_DAY,
  MS_PER_HOUR,
  type PurchaseStand,
} from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import { after } from "../../test/renewal-fixtures";
import { archiveSoldPlan, createBoughtDays, runAt } from "../../test/upcoming-end-fixtures";
import { iamInviteTokenApi } from "../iam/invite-token";

const TWO_DAYS_BEFORE = after(ENDS_AT, -2 * MS_PER_DAY);
const AN_HOUR_BEFORE = after(ENDS_AT, -MS_PER_HOUR);
const LATER_END = after(ENDS_AT, MS_PER_HOUR);
const NEXT_DAY_END = after(ENDS_AT, MS_PER_DAY);
const KEY_IS_SAFE_MS = 23 * MS_PER_HOUR;
const NEW_PASSWORD = "a new password 27";

const ids = createBillingFixtureIds();

beforeEach(() => {
  observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const createWithTwo = async (laterEnd: Date) => {
  const { stand, subscription: first } = await createNewcomer(ids);
  const { stand: laterStand, subscription: later } = await addSubscription(ids, stand, laterEnd);

  return { stand, laterStand, first, later };
};

describe("two subscriptions of one buyer without a password", () => {
  it("that end an hour apart bring one letter, about the earlier end", async () => {
    const { stand, first } = await createWithTwo(LATER_END);
    const mail = createFakeEmail();
    const { reminders } = await runAt(stand, TWO_DAYS_BEFORE, mail);

    expect(keysSentBy(mail)).toEqual([reminderKeyOf(first.id, ENDS_AT)]);
    expect(reminders).toBe(1);
    expect(await listReminders(stand.buyer.id)).toHaveLength(1);
    expect(await listLiveLinksOf(stand.buyer.id)).toHaveLength(1);
  });

  it("that end at one instant bring one letter, about the lower id", async () => {
    const { stand, first, later } = await createWithTwo(ENDS_AT);
    const [lower = ""] = [first.id, later.id].sort();
    const mail = createFakeEmail();

    await runAt(stand, TWO_DAYS_BEFORE, mail);

    expect(keysSentBy(mail)).toEqual([reminderKeyOf(lower, ENDS_AT)]);
    expect(await listReminders(stand.buyer.id)).toHaveLength(1);
  });

  it("that end a day apart bring the second letter once the first end has come", async () => {
    const { stand, first, later } = await createWithTwo(NEXT_DAY_END);
    const ofFirst = reminderKeyOf(first.id, ENDS_AT);
    const ofLater = reminderKeyOf(later.id, NEXT_DAY_END);
    const reminders: number[] = [];

    for (const instant of [REMINDED_AT, TWO_DAYS_BEFORE, AN_HOUR_BEFORE]) {
      reminders.push((await runAt(stand, instant)).reminders);
    }

    expect(reminders).toEqual([1, 0, 0]);
    expect(await listReminderKeys(stand.buyer.id)).toEqual([ofFirst]);

    await runAt(stand, ENDS_AT);

    expect(await listReminders(stand.buyer.id)).toMatchObject([
      { eventKey: ofFirst },
      { eventKey: ofLater, createdAt: ENDS_AT, lapsesAt: NEXT_DAY_END, outcome: "SENT" },
    ]);
    expect((await listOwedKinds(stand.buyer.id)).sort()).toEqual([
      "NO_PASSWORD",
      REMINDER,
      REMINDER,
    ]);
    expect(await listLiveLinksOf(stand.buyer.id)).toMatchObject([
      { createdAt: ENDS_AT, expiresAt: after(ENDS_AT, LINK_LIFE_MS) },
    ]);
  });

  it("are both charged at their ends when the one letter has set the password", async () => {
    const { stand, laterStand } = await createWithTwo(LATER_END);
    const charged: number[] = [];

    payCharges(stand);

    const plainToken = await receiveReminder(stand, TWO_DAYS_BEFORE);

    await atInstant(TWO_DAYS_BEFORE, () =>
      iamInviteTokenApi.consume(plainToken, { password: NEW_PASSWORD }),
    );

    for (const instant of [AN_HOUR_BEFORE, ENDS_AT, LATER_END]) {
      charged.push((await runAt(stand, instant)).charges.paid);
    }

    expect(charged).toEqual([0, 1, 1]);
    expect((await listRenewals(stand)).map(({ productId }) => productId)).toEqual([
      stand.onSale.product.id,
      laterStand.onSale.product.id,
    ]);
    expect((await listOwedKinds(stand.buyer.id)).sort()).toEqual([REMINDER, "RENEWED", "RENEWED"]);
  });
});

const createWithShortFirst = async (): Promise<PurchaseStand> => {
  const { stand } = await createBoughtDays(ids, await createPurchaseStand(ids), {
    days: 3,
    endsAt: ENDS_AT,
    isRenewing: true,
  });

  await takePasswordAway(stand.buyer.id);

  return stand;
};

const createWithClosedFirst = async (): Promise<PurchaseStand> => {
  const { stand } = await createNewcomer(ids);

  await archiveSoldPlan(stand);

  return stand;
};

const createWithClosedFirstThatWaits = async (): Promise<PurchaseStand> => {
  const stand = await createWithClosedFirst();

  stand.clock.set(TWO_DAYS_BEFORE);
  await createInvoicedPurchase(stand, { autoRenew: true });

  return stand;
};

describe("an earlier end that is not told of", () => {
  it.each([
    ["a period of three days", createWithShortFirst],
    ["a program closed for good", createWithClosedFirst],
    ["a program closed for good whose notice waits", createWithClosedFirstThatWaits],
  ])("leaves the letter to the later one in the same run: %s", async (_name, createFirst) => {
    const stand = await createFirst();
    const { subscription: later } = await addSubscription(ids, stand, LATER_END);

    await runAt(stand, TWO_DAYS_BEFORE);

    expect(await listReminderKeys(stand.buyer.id)).toEqual([reminderKeyOf(later.id, LATER_END)]);
  });

  it("leaves the letter to the later one in the same run: a write that is refused", async () => {
    const { stand, first, later } = await createWithTwo(LATER_END);
    const refusal = await refuseWrites({
      table: "app_billing_emails",
      column: "subscriptionId",
      value: first.id,
    });

    try {
      await runAt(stand, TWO_DAYS_BEFORE);
    } finally {
      await refusal.allow();
    }

    expect(await listReminderKeys(stand.buyer.id)).toEqual([reminderKeyOf(later.id, LATER_END)]);
  });
});

type Unsent = [outcome: string, spend: (two: Awaited<ReturnType<typeof createWithTwo>>) => unknown];

const UNSENT: Unsent[] = [
  [
    "LAPSED",
    async ({ stand, first }) => {
      await oweReminder(stand, TWO_DAYS_BEFORE);
      await cleanupRaw.subscription.update({
        where: { id: first.id },
        data: { status: "CANCELED", canceledAt: TWO_DAYS_BEFORE, cardToken: null },
      });
      await sendLetters(stand, createFakeEmail());
    },
  ],
  [
    "GIVEN_UP",
    async ({ stand }) => {
      const mail = createFakeEmail();

      mail.answerAlways(failedWith(null, "timeout"));
      await runAt(stand, TWO_DAYS_BEFORE, mail);
      await runAt(stand, after(TWO_DAYS_BEFORE, KEY_IS_SAFE_MS + 1), mail);
    },
  ],
];

describe("an earlier reminder that never left", () => {
  it.each(UNSENT)("makes room for the later one in the next run: %s", async (outcome, spend) => {
    const two = await createWithTwo(LATER_END);
    const { stand, first, later } = two;
    const mail = createFakeEmail();

    await spend(two);

    expect(await listReminders(stand.buyer.id)).toMatchObject([
      { eventKey: reminderKeyOf(first.id, ENDS_AT), outcome },
    ]);

    await runAt(stand, after(TWO_DAYS_BEFORE, MS_PER_DAY), mail);

    expect(keysSentBy(mail)).toEqual([reminderKeyOf(later.id, LATER_END)]);
  });
});

describe("two buyers without a password whose periods end together", () => {
  it("get a letter each", async () => {
    const { stand } = await createNewcomer(ids);
    const other = await createOtherNewcomer(ids, stand);
    const mail = createFakeEmail();

    expect((await runAt(stand, REMINDED_AT, mail)).reminders).toBe(2);
    expect(mail.sent.map(({ to }) => to.email).sort()).toEqual(
      [stand.buyer.email, other.buyer.email].sort(),
    );
    expect(await listLiveLinksOf(stand.buyer.id)).toHaveLength(1);
    expect(await listLiveLinksOf(other.buyer.id)).toHaveLength(1);
  });
});
