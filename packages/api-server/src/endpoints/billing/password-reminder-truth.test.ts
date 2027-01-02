import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { createFakeEmail, failedWith } from "../../test/fake-email";
import { refundInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createLink,
  deleteAccount,
  LINK_LIFE_MS,
  listLiveLinksOf,
  setPassword,
} from "../../test/order-fixtures";
import { buyAsAthlete, LINK_IN_LETTER, sendLetters } from "../../test/order-flows";
import { keysSentBy, listEmailsOf } from "../../test/owed-email-fixtures";
import {
  atInstant,
  createNewcomer,
  ENDS_AT,
  inviteByCoach,
  listReminders,
  ordersOf,
  oweReminder,
  REMINDED_AT,
  REMINDER,
  reminderKeyOf,
} from "../../test/password-reminder-fixtures";
import { createAppliedPayment } from "../../test/payment-fixtures";
import { MS_PER_DAY, MS_PER_HOUR } from "../../test/purchase-stand";
import { after, type Subscriber } from "../../test/renewal-fixtures";
import { createProductOnSale } from "../../test/storefront-fixtures";
import { NOTICE_MS, runAt } from "../../test/upcoming-end-fixtures";

const LONG_AGO = new Date("2020-01-01T00:00:00.000Z");
const NEW_END = after(ENDS_AT, 28 * MS_PER_DAY);
const PART_CENTS = 10_000;

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

type Change = (subscriber: Subscriber) => Promise<unknown>;

const changeRow =
  (data: Parameters<typeof cleanupRaw.subscription.update>[0]["data"]): Change =>
  ({ subscription }) =>
    cleanupRaw.subscription.update({ where: { id: subscription.id }, data });

const changeLink =
  (data: Parameters<typeof cleanupRaw.userInviteToken.updateMany>[0]["data"]): Change =>
  ({ stand }) =>
    cleanupRaw.userInviteToken.updateMany({ where: { userId: stand.buyer.id }, data });

const refund =
  (returnedCents?: number): Change =>
  async ({ stand, invoice }) => {
    refundInvoice(invoice, stand.clock.now(), returnedCents);
    await stand.webhook.receive(stand.payment.tell(invoice));
  };

const NO_LONGER_TRUE: [name: string, change: Change][] = [
  ["the password is set", ({ stand }) => setPassword(stand.buyer.id)],
  [
    "the subscription is cancelled",
    changeRow({ status: "CANCELED", canceledAt: REMINDED_AT, cardToken: null }),
  ],
  ["the payment is returned in full", refund()],
  ["the renewal is off", changeRow({ autoRenew: false })],
  ["the account is deleted", ({ stand }) => deleteAccount(stand.buyer, REMINDED_AT)],
  ["the period has reached its end", async ({ stand }) => stand.clock.set(ENDS_AT)],
  ["its link is used", changeLink({ consumedAt: REMINDED_AT })],
  ["its link is over", changeLink({ expiresAt: REMINDED_AT })],
  ["a coach repeats the invitation", ({ stand }) => inviteByCoach(ids, stand)],
];

describe("a reminder that is no longer true when it is to leave", () => {
  it.each(NO_LONGER_TRUE)("lapses without a letter and without an error: %s", async (_, change) => {
    const subscriber = await createNewcomer(ids);
    const { stand } = subscriber;
    const mail = createFakeEmail();

    await oweReminder(stand);
    await change(subscriber);
    await sendLetters(stand, mail);

    expect(await listReminders(stand.buyer.id)).toMatchObject([{ outcome: "LAPSED" }]);
    expect(mail.sent).toEqual([]);
    expect(observers.lines.filter(({ level }) => level === "error")).toEqual([]);
    expect(observers.reports).toEqual([]);
  });

  it("lapses at the end of the period while its link still lives", async () => {
    const { stand } = await createNewcomer(ids);
    const mail = createFakeEmail();
    const owedAt = after(ENDS_AT, -2 * MS_PER_DAY);

    await oweReminder(stand, owedAt);
    stand.clock.set(ENDS_AT);
    await sendLetters(stand, mail);

    expect(await listReminders(stand.buyer.id)).toMatchObject([{ outcome: "LAPSED" }]);
    expect(mail.sent).toEqual([]);
    expect(await listLiveLinksOf(stand.buyer.id)).toMatchObject([
      { expiresAt: after(owedAt, LINK_LIFE_MS) },
    ]);
    expect(observers.lines.filter(({ level }) => level === "error")).toEqual([]);
    expect(observers.reports).toEqual([]);
  });

  it("does not leave at a second try either, once its link was replaced", async () => {
    const { stand } = await createNewcomer(ids);
    const mail = createFakeEmail();

    mail.answerNext(failedWith(null, "timeout"));
    await runAt(stand, REMINDED_AT, mail);
    await inviteByCoach(ids, stand);
    await runAt(stand, after(REMINDED_AT, MS_PER_HOUR), mail);

    expect(await listReminders(stand.buyer.id)).toMatchObject([{ outcome: "LAPSED" }]);
    expect(mail.sent).toHaveLength(1);
  });
});

const REPLACED_BY_A_LETTER: [name: string, replace: Change][] = [
  [
    "a payment for another program",
    async ({ stand }) =>
      buyAsAthlete({ ...stand, onSale: await createProductOnSale(ids) }, { autoRenew: true }),
  ],
  [
    "a letter that he asked for again",
    async ({ stand }) => {
      const { plainToken } = await createLink(stand.buyer.id, { createdAt: LONG_AGO });

      await atInstant(REMINDED_AT, () => ordersOf(stand).sendLetterByLink(plainToken));
    },
  ],
];

describe("a reminder whose link another letter has replaced", () => {
  it.each(REPLACED_BY_A_LETTER)("leaves the word to that letter: %s", async (_name, replace) => {
    const subscriber = await createNewcomer(ids);
    const { stand } = subscriber;

    await oweReminder(stand);
    await replace(subscriber);

    const letters = await sendLetters(stand, createFakeEmail());

    expect(
      (await listEmailsOf(stand.buyer.id)).map(({ kind, outcome }) => `${kind} ${outcome}`).sort(),
    ).toEqual(["ACTIVE SENT", `${REMINDER} LAPSED`]);
    expect(letters.map(({ email }) => email.text)).toEqual([expect.stringMatching(LINK_IN_LETTER)]);
  });
});

describe("a reminder after a part of the payment was returned", () => {
  it("leaves", async () => {
    const subscriber = await createNewcomer(ids);
    const { stand, subscription } = subscriber;
    const mail = createFakeEmail();

    await oweReminder(stand);
    await refund(PART_CENTS)(subscriber);
    await sendLetters(stand, mail);

    expect(keysSentBy(mail)).toEqual([reminderKeyOf(subscription.id, ENDS_AT)]);
  });
});

const payNextPeriod = async ({ stand, subscription }: Subscriber): Promise<void> => {
  const paidAt = stand.clock.now();

  await createAppliedPayment(
    stand,
    subscription.id,
    { paidAt, periodStart: ENDS_AT, periodEnd: NEW_END },
    { autoRenew: true, deliveredAt: paidAt },
  );
  await cleanupRaw.subscription.update({
    where: { id: subscription.id },
    data: { currentPeriodEnd: NEW_END },
  });
};

describe("a period that a new payment has moved", () => {
  it.each([
    ["before its reminder left", "LAPSED", false],
    ["after its reminder left", "SENT", true],
  ])("gets a reminder of its own: %s", async (_name, outcome, isSentBefore) => {
    const subscriber = await createNewcomer(ids);
    const { stand, subscription } = subscriber;
    const mail = createFakeEmail();
    const ofOldEnd = reminderKeyOf(subscription.id, ENDS_AT);
    const ofNewEnd = reminderKeyOf(subscription.id, NEW_END);

    await oweReminder(stand);

    if (isSentBefore) {
      await sendLetters(stand, mail);
    }

    await payNextPeriod(subscriber);
    await sendLetters(stand, mail);

    expect(await listReminders(stand.buyer.id)).toMatchObject([{ eventKey: ofOldEnd, outcome }]);

    await runAt(stand, after(NEW_END, -NOTICE_MS), mail);

    expect(await listReminders(stand.buyer.id)).toMatchObject([
      { eventKey: ofOldEnd, outcome },
      { eventKey: ofNewEnd, outcome: "SENT" },
    ]);
    expect(keysSentBy(mail)).toEqual(isSentBefore ? [ofOldEnd, ofNewEnd] : [ofNewEnd]);
  });
});

describe("a reminder whose facts cannot be read", () => {
  it("is given up while its link lives", async () => {
    const { stand } = await createNewcomer(ids);
    const mail = createFakeEmail();

    await oweReminder(stand);

    const [owed] = await listReminders(stand.buyer.id);

    await cleanupRaw.billingEmail.update({ where: { id: owed?.id ?? "" }, data: { facts: {} } });
    await sendLetters(stand, mail);

    expect(await listReminders(stand.buyer.id)).toMatchObject([
      { outcome: "GIVEN_UP", failureCode: "FACTS_UNREADABLE" },
    ]);
    expect(mail.sent).toEqual([]);
  });
});
