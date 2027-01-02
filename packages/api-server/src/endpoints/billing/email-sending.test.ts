import { type BillingEmailKind } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { errorEventsOf } from "../../test/billing-run-fixtures";
import { createClock } from "../../test/concurrency";
import { createFakeEmail, SENT } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import {
  createOwedCrowd,
  createOwedEmail,
  keysOf,
  keysSentBy,
  readEmail,
  sendList,
} from "../../test/owed-email-fixtures";
import { MS_PER_HOUR, MS_PER_SECOND, PURCHASE_NOW } from "../../test/purchase-stand";

const PROFILE_URL = "http://localhost:3002/athlete/profile";
const PROGRAMS_URL = "http://localhost:3001/storefront";
const INVITE_URL = "http://localhost:3002/invite/";
const ALL_SENT = { failed: 0, stoppedBy: null };

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

type Words = { subject: (title: string) => string; lines: (title: string) => string[] };

const WORDS: Record<BillingEmailKind, Words> = {
  ACTIVE: {
    subject: (title) => `Payment received: ${title}`,
    lines: (title) => [
      `We received your payment of 1,200 UAH for ${title}.`,
      "Your access lasts until 7 April 2027. It renews by itself, and the next charge is on 7 April 2027.",
    ],
  },
  RENEWED: {
    subject: (title) => `Renewed: ${title}`,
    lines: (title) => [
      `We charged 1,200 UAH to your card for ${title}.`,
      "Your access now lasts until 7 April 2027. The next charge is on 7 April 2027.",
    ],
  },
  CHARGE_FAILED: {
    subject: (title) => `Payment failed: ${title}`,
    lines: (title) => [
      `We could not charge your card for ${title}.`,
      "Your access stays open for 48 hours until 12 March 2027, 14:00 Kyiv time. We will try the same card once more after 11 March 2027, 14:00 Kyiv time.",
    ],
  },
  LAST_DAY: {
    subject: (title) => `Your access is about to close: ${title}`,
    lines: (title) => [
      `We tried your card again for ${title}, and the payment did not go through.`,
      "Your access closes on 12 March 2027, 14:00 Kyiv time. We will not charge this card again on our own.",
    ],
  },
  CLOSED: {
    subject: (title) => `Your access is closed: ${title}`,
    lines: (title) => [
      `We did not receive the payment for ${title}, so your access is closed.`,
      "To come back, open your profile and buy it again.",
    ],
  },
  CANCELED: {
    subject: (title) => `Cancelled: ${title}`,
    lines: (title) => [
      `You cancelled ${title}. There will be no further charge.`,
      "Your access lasts until 7 April 2027.",
    ],
  },
  ENDS_SOON: {
    subject: (title) => `Ending on 12 March 2027: ${title}`,
    lines: (title) => [
      `Your access to ${title} ends on 12 March 2027. It does not renew by itself.`,
      "To continue, open your profile and pay for the next period.",
    ],
  },
  PROGRAM_CLOSED: {
    subject: (title) => `No more renewals: ${title}`,
    lines: (title) => [
      `${title} is no longer available to you, so your subscription will not renew. There will be no further charge.`,
      "Your access lasts until 12 March 2027.",
    ],
  },
  NO_PASSWORD: {
    subject: (title) => `Not renewed: ${title}`,
    lines: (title) => [
      `Your subscription to ${title} did not renew, because your account had no password when the paid period ended. We did not take any money for a new period.`,
      "Your access ended on 10 March 2027.",
      "To come back, buy it again on the site.",
    ],
  },
  PASSWORD_REMINDER: {
    subject: (title) => `Set your password by 12 March 2027: ${title}`,
    lines: (title) => [
      `${title} is paid until 12 March 2027, 14:00 Kyiv time. If your account still has no password on 12 March 2027, the subscription will not renew.`,
      "Your account has no password yet. Set it with the button below, and you can sign in.",
    ],
  },
};

const ADDRESSES: Partial<Record<BillingEmailKind, string>> = {
  NO_PASSWORD: PROGRAMS_URL,
  PASSWORD_REMINDER: INVITE_URL,
};

const KINDS = Object.entries(WORDS) as [BillingEmailKind, Words][];

describe("an owed email", () => {
  it.each(KINDS)("goes out once under its own key: %s", async (kind, { subject, lines }) => {
    const owed = await createOwedEmail(ids, kind);
    const mail = createFakeEmail();
    const clock = createClock(PURCHASE_NOW);
    const { title } = owed.onSale.product;
    const address = ADDRESSES[kind] ?? PROFILE_URL;

    expect(await sendList(mail, clock)).toEqual({ ...ALL_SENT, done: 1 });
    expect(mail.sent).toMatchObject([
      {
        to: { email: owed.buyer.email },
        idempotencyKey: owed.email.eventKey,
        email: { subject: subject(title) },
      },
    ]);
    expect(
      ["Hi,", ...lines(title), address].filter(
        (line) => mail.sent[0]?.email.text.includes(line) !== true,
      ),
    ).toEqual([]);
    expect(mail.sent[0]?.email.html).toContain(address);
    expect(await readEmail(owed)).toMatchObject({
      outcome: "SENT",
      settledAt: PURCHASE_NOW,
      attempts: 1,
    });

    clock.advance(MS_PER_HOUR);
    expect(await sendList(mail, clock)).toEqual({ ...ALL_SENT, done: 0 });
    expect(mail.sent).toHaveLength(1);
    expect(errorEventsOf(observers)).toEqual([]);
  });

  it("goes to the address of the moment and says what was true at the event", async () => {
    const owed = await createOwedEmail(ids, "ACTIVE");
    const mail = createFakeEmail();
    const address = `test-${crypto.randomUUID()}@test.local`;
    const { id, title } = owed.onSale.product;

    await cleanupRaw.user.update({ where: { id: owed.buyer.id }, data: { email: address } });
    await cleanupRaw.product.update({ where: { id }, data: { title: "Another title" } });
    await cleanupRaw.price.update({
      where: { id: owed.onSale.price.id },
      data: { amountCents: 777_700 },
    });
    await sendList(mail, createClock(PURCHASE_NOW));

    expect(mail.sent).toMatchObject([
      { to: { email: address }, email: { subject: `Payment received: ${title}` } },
    ]);
    expect(mail.sent[0]?.email.text).toContain(
      `We received your payment of 1,200 UAH for ${title}.`,
    );
  });

  it("goes out after its claim is stored and outside a transaction", async () => {
    const owed = await createOwedEmail(ids, "ACTIVE");
    const mail = createFakeEmail();
    const seen: unknown[] = [];

    mail.answerNext(async () => {
      const [held] = await cleanupRaw.$queryRaw<{ open: number }[]>`
        SELECT count(*)::int AS open FROM pg_stat_activity
        WHERE datname = current_database() AND state LIKE 'idle in transaction%'
      `;

      seen.push(held?.open, await readEmail(owed));

      return SENT;
    });
    await sendList(mail, createClock(PURCHASE_NOW));

    expect(seen).toMatchObject([
      0,
      { firstTriedAt: PURCHASE_NOW, triedAt: PURCHASE_NOW, attempts: 1, settledAt: null },
    ]);
  });
});

describe("a list of owed emails", () => {
  it("goes from the oldest on, stops at its limit and leaves the rest to the next", async () => {
    const crowd = await createOwedCrowd(ids, 3);
    const mail = createFakeEmail();
    const clock = createClock(PURCHASE_NOW);

    expect(await sendList(mail, clock, { limit: 2 })).toEqual({
      done: 2,
      failed: 0,
      stoppedBy: "LIMIT",
    });
    expect(keysSentBy(mail)).toEqual(keysOf(crowd.slice(0, 2)));

    expect(await sendList(mail, clock, { limit: 2 })).toEqual({ ...ALL_SENT, done: 1 });
    expect(keysSentBy(mail)).toEqual(keysOf(crowd));
  });

  it("starts nothing once its time is over", async () => {
    const crowd = await createOwedCrowd(ids, 3);
    const mail = createFakeEmail();
    const clock = createClock(PURCHASE_NOW);

    mail.answerAlways(() => {
      clock.advance(10 * MS_PER_SECOND);

      return SENT;
    });

    expect(await sendList(mail, clock, { ms: 15 * MS_PER_SECOND })).toEqual({
      done: 2,
      failed: 0,
      stoppedBy: "TIME",
    });
    expect(keysSentBy(mail)).toEqual(keysOf(crowd.slice(0, 2)));
    expect(await Promise.all(crowd.map(readEmail))).toMatchObject([
      { outcome: "SENT" },
      { outcome: "SENT" },
      { settledAt: null, triedAt: null, attempts: 0 },
    ]);
  });
});
