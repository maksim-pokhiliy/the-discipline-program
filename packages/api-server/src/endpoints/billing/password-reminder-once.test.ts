import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { prisma } from "../../db/client";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling, textOf } from "../../test/billing-observers";
import { createNeighbour, payCharges } from "../../test/billing-run-fixtures";
import { createFakeEmail, failedWith, SENT } from "../../test/fake-email";
import {
  cleanupOrderFixtures,
  createLink,
  listLinksOf,
  listLiveLinksOf,
} from "../../test/order-fixtures";
import { sendLetters } from "../../test/order-flows";
import { keysSentBy } from "../../test/owed-email-fixtures";
import { listOwedKinds } from "../../test/owed-email-reads";
import {
  createNewcomer,
  createOtherNewcomer,
  ENDS_AT,
  inviteByCoach,
  listReminders,
  oweReminder,
  REMINDED_AT,
  REMINDER,
  reminderKeyOf,
} from "../../test/password-reminder-fixtures";
import { MS_PER_HOUR, type PurchaseStand } from "../../test/purchase-stand";
import { refuseWrites } from "../../test/refused-writes";
import { after } from "../../test/renewal-fixtures";
import { runAt } from "../../test/upcoming-end-fixtures";

const NOTICE_FAILED = "billing.subscription.notice_failed";
const REFUSED_BY_POSTGRES = "synthetic\u0000id";
const KEY_IS_SAFE_MS = 23 * MS_PER_HOUR;
const AN_HOUR_LATER = after(REMINDED_AT, MS_PER_HOUR);

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

describe("a reminder that the mail did not take at once", () => {
  it("is tried again with the same key, the same words and the same link", async () => {
    const { stand, subscription } = await createNewcomer(ids);
    const mail = createFakeEmail();

    mail.answerNext(failedWith(500, "internal_server_error"), SENT);
    await runAt(stand, REMINDED_AT, mail);
    await runAt(stand, AN_HOUR_LATER, mail);

    expect(keysSentBy(mail)).toEqual([
      reminderKeyOf(subscription.id, ENDS_AT),
      reminderKeyOf(subscription.id, ENDS_AT),
    ]);
    expect(mail.sent[1]).toEqual(mail.sent[0]);
    expect(await listReminders(stand.buyer.id)).toMatchObject([{ outcome: "SENT", attempts: 2 }]);
    expect(await listLinksOf(stand.buyer.id)).toHaveLength(1);
  });

  it("leaves with the next run when the first one ended before the sending", async () => {
    const { stand, subscription } = await createNewcomer(ids);
    const mail = createFakeEmail();

    await oweReminder(stand);

    expect((await runAt(stand, AN_HOUR_LATER, mail)).reminders).toBe(0);
    expect(keysSentBy(mail)).toEqual([reminderKeyOf(subscription.id, ENDS_AT)]);
    expect(await listReminders(stand.buyer.id)).toMatchObject([{ outcome: "SENT", attempts: 1 }]);
  });
});

type Spent = [outcome: string, spend: (stand: PurchaseStand) => Promise<void>];

const SPENT: Spent[] = [
  [
    "LAPSED",
    async (stand) => {
      await oweReminder(stand);
      await inviteByCoach(ids, stand);
      await sendLetters(stand, createFakeEmail());
    },
  ],
  [
    "GIVEN_UP",
    async (stand) => {
      const mail = createFakeEmail();

      mail.answerAlways(failedWith(null, "timeout"));
      await runAt(stand, REMINDED_AT, mail);
      await runAt(stand, after(REMINDED_AT, KEY_IS_SAFE_MS + 1), mail);
    },
  ],
];

describe("a reminder that did not leave", () => {
  it.each(SPENT)("is not owed again for the same end: %s", async (outcome, spend) => {
    const { stand } = await createNewcomer(ids);
    const mail = createFakeEmail();

    await spend(stand);

    expect(await listReminders(stand.buyer.id)).toMatchObject([{ outcome }]);

    const later = await runAt(stand, after(ENDS_AT, -MS_PER_HOUR), mail);

    expect(later.reminders).toBe(0);
    expect(await listReminders(stand.buyer.id)).toHaveLength(1);
    expect(mail.sent).toEqual([]);
  });
});

describe("a reminder that the database refuses to write", () => {
  it("is one error, keeps the older link, stops nobody and comes with the next run", async () => {
    const { stand, subscription } = await createNewcomer(ids);
    const other = await createOtherNewcomer(ids, stand);
    const { link } = await createLink(stand.buyer.id, {
      createdAt: after(REMINDED_AT, -MS_PER_HOUR),
    });
    const refusal = await refuseWrites({
      table: "app_billing_emails",
      column: "subscriptionId",
      value: subscription.id,
    });

    try {
      await runAt(stand, REMINDED_AT);
    } finally {
      await refusal.allow();
    }

    const failures = observers.linesOf(NOTICE_FAILED);

    expect(failures.map(({ level }) => level)).toEqual(["error"]);
    expect(textOf(failures)).toContain(subscription.id);
    expect(await listOwedKinds(other.buyer.id)).toEqual([REMINDER]);
    expect(await listLinksOf(stand.buyer.id)).toEqual([link]);

    await runAt(stand, AN_HOUR_LATER);

    expect(await listOwedKinds(stand.buyer.id)).toEqual([REMINDER]);
    expect(await listLiveLinksOf(stand.buyer.id)).toMatchObject([{ createdAt: AN_HOUR_LATER }]);
  });
});

const refuseReadOfBuyersWithoutPassword = (): void => {
  const findMany = prisma.subscription.findMany.bind(prisma.subscription);

  vi.spyOn(prisma.subscription, "findMany").mockImplementation((args) =>
    JSON.stringify(args?.where ?? {}).includes('"password":null')
      ? findMany({ ...args, where: { id: REFUSED_BY_POSTGRES } })
      : findMany(args),
  );
};

describe("a failed read of the buyers without a password", () => {
  it("is one error without a subscription, and the run goes on to its end", async () => {
    const { stand } = await createNewcomer(ids);
    const { buyer } = stand;

    stand.clock.set(REMINDED_AT);

    const due = await createNeighbour(ids, stand, { form: "due" });
    const oneOff = await createNeighbour(ids, stand, {
      form: "running",
      endsAt: ENDS_AT,
      subscription: { autoRenew: false, cardToken: null },
    });

    payCharges(stand);
    refuseReadOfBuyersWithoutPassword();

    const report = await runAt(stand, REMINDED_AT);
    const failures = observers.linesOf(NOTICE_FAILED);

    expect(failures).toMatchObject([{ level: "error", data: { kind: REMINDER } }]);
    expect(failures[0]?.data).not.toHaveProperty("subscriptionId");
    expect(report).toMatchObject({ reminders: 1, charges: { paid: 1 } });
    expect(await listOwedKinds(due.buyer.id)).toEqual(["RENEWED"]);
    expect(await listOwedKinds(oneOff.buyer.id)).toEqual(["ENDS_SOON"]);
    expect(await listOwedKinds(buyer.id)).toEqual([]);
  });
});
