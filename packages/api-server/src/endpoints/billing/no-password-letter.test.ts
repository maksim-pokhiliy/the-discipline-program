import { type BillingEmailKind, type Prisma } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling } from "../../test/billing-observers";
import { payCharges, runOf } from "../../test/billing-run-fixtures";
import { createClock } from "../../test/concurrency";
import { createFakeEmail, failedWith } from "../../test/fake-email";
import { cleanupRaw } from "../../test/helpers";
import { createSubscriberWithoutPassword } from "../../test/no-password-fixtures";
import {
  cleanupOrderFixtures,
  createOrderStandWithoutPassword,
  setPassword,
} from "../../test/order-fixtures";
import { buyAsAthlete, LINK_IN_LETTER } from "../../test/order-flows";
import {
  createOwedEmail,
  GRACE_ENDS_AT,
  keysSentBy,
  listEmailsOf,
  OWED_FORMS,
  PERIOD_ENDS_AT,
  readEmail,
  sendList,
  THREE_DAYS_ON,
} from "../../test/owed-email-fixtures";
import { MS_PER_DAY, MS_PER_HOUR, PURCHASE_NOW } from "../../test/purchase-stand";
import { after } from "../../test/renewal-fixtures";

const HOUR_AGO = after(PURCHASE_NOW, -MS_PER_HOUR);
const SERVER_ERROR = failedWith(500, "internal_server_error");

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

type Row = Parameters<typeof createOwedEmail>[2] & object;

const IN_GRACE: Row = {
  row: {
    status: "PAST_DUE",
    endedAt: null,
    currentPeriodEnd: after(PURCHASE_NOW, -MS_PER_DAY),
    graceEndsAt: GRACE_ENDS_AT,
  },
  facts: { accessEndsAt: GRACE_ENDS_AT, isInGrace: true, isAccessOver: false },
};

const PAID: Prisma.SubscriptionUncheckedUpdateInput = {
  status: "ACTIVE",
  endedAt: null,
  graceEndsAt: null,
  currentPeriodEnd: PERIOD_ENDS_AT,
};

type Bought = [name: string, owed: Row, bought: Prisma.SubscriptionUncheckedUpdateInput];

const BOUGHT_AGAIN: Bought[] = [
  ["a subscription after the end", {}, { ...PAID, autoRenew: true }],
  ["one period after the end", {}, { ...PAID, autoRenew: false }],
  ["a subscription in the grace", IN_GRACE, { ...PAID, autoRenew: true }],
  ["one period in the grace", IN_GRACE, { ...PAID, autoRenew: false }],
];

describe("the letter about a renewal stopped for want of a password", () => {
  it("leaves also when the password was set before it could leave", async () => {
    const { stand } = await createSubscriberWithoutPassword(ids);
    const mail = createFakeEmail();
    const { title } = stand.onSale.product;

    payCharges(stand);
    mail.answerNext(SERVER_ERROR);
    await runOf(stand, mail);
    await setPassword(stand.buyer.id);
    stand.clock.advance(MS_PER_HOUR);
    await runOf(stand, mail);

    expect(await listEmailsOf(stand.buyer.id)).toMatchObject([
      { kind: "NO_PASSWORD", outcome: "SENT", attempts: 2 },
    ]);
    expect(mail.sent.map(({ email }) => email.subject)).toEqual([
      `Not renewed: ${title}`,
      `Not renewed: ${title}`,
    ]);
    expect(stand.payment.calls).toEqual([]);
  });

  it.each(BOUGHT_AGAIN)("does not leave when he bought %s", async (_name, row, bought) => {
    const owed = await createOwedEmail(ids, "NO_PASSWORD", row);
    const mail = createFakeEmail();

    await cleanupRaw.subscription.update({ where: { id: owed.subscription.id }, data: bought });
    await sendList(mail, createClock(PURCHASE_NOW));

    expect(await readEmail(owed)).toMatchObject({ outcome: "LAPSED", settledAt: PURCHASE_NOW });
    expect(mail.sent).toEqual([]);
    expect(observers.reports).toEqual([]);
  });

  it.each<[string, Date, Row]>([
    ["three days after it was owed", THREE_DAYS_ON, {}],
    ["at the end of the grace that it names", GRACE_ENDS_AT, IN_GRACE],
  ])("lapses unsent %s, and leaves a moment before", async (_name, instant, row) => {
    const late = await createOwedEmail(ids, "NO_PASSWORD", row);
    const mail = createFakeEmail();

    await sendList(mail, createClock(instant));

    expect(await readEmail(late)).toMatchObject({ outcome: "LAPSED" });
    expect(mail.sent).toEqual([]);

    const inTime = await createOwedEmail(ids, "NO_PASSWORD", row);

    await sendList(mail, createClock(after(instant, -1)));

    expect(await readEmail(inTime)).toMatchObject({ outcome: "SENT" });
    expect(keysSentBy(mail)).toEqual([inTime.email.eventKey]);
  });
});

const oweUnsent = async (
  subscriptionId: string,
  kind: BillingEmailKind,
  facts: Record<string, unknown>,
): Promise<string> => {
  const eventKey = `${kind.toLowerCase()}:test-${crypto.randomUUID()}`;
  const { facts: ofKind } = OWED_FORMS[kind];

  await cleanupRaw.billingEmail.create({
    data: {
      eventKey,
      kind,
      subscriptionId,
      facts: JSON.parse(JSON.stringify({ productTitle: "Any program", ...ofKind, ...facts })),
      createdAt: HOUR_AGO,
      lapsesAt: after(PURCHASE_NOW, MS_PER_HOUR),
    },
  });

  return eventKey;
};

describe("the letters that wait when the renewal stops", () => {
  it.each<[BillingEmailKind, "due" | "in-grace"]>([
    ["ACTIVE", "due"],
    ["CHARGE_FAILED", "in-grace"],
    ["LAST_DAY", "in-grace"],
  ])("leave only the one about the password: %s lapses", async (kind, form) => {
    const { stand, subscription } = await createSubscriberWithoutPassword(ids, { form });
    const { id, currentPeriodEnd, graceEndsAt } = subscription;
    const mail = createFakeEmail();
    const waiting = await oweUnsent(
      id,
      kind,
      kind === "ACTIVE"
        ? { accessEndsAt: currentPeriodEnd, nextChargeAt: currentPeriodEnd }
        : { graceEndsAt },
    );

    payCharges(stand);
    await runOf(stand, mail);

    expect(keysSentBy(mail)).toEqual([`no-password:${id}:${currentPeriodEnd.toISOString()}`]);
    expect(
      await cleanupRaw.billingEmail.findUnique({ where: { eventKey: waiting } }),
    ).toMatchObject({ outcome: "LAPSED" });
  });

  it("goes after the letter with the link, and the two do not contradict each other", async () => {
    const stand = await createOrderStandWithoutPassword(ids);
    const mail = createFakeEmail();
    const { title } = stand.onSale.product;

    payCharges(stand);
    await buyAsAthlete(stand, { periodCount: 1, periodUnit: "DAY", autoRenew: true });
    stand.clock.advance(MS_PER_DAY);
    await runOf(stand, mail);

    expect(mail.sent.map(({ email }) => email.subject)).toEqual([
      `Payment received: ${title}`,
      `Not renewed: ${title}`,
    ]);

    const [first = "", second = ""] = mail.sent.map(({ email }) => email.text);

    expect(first).toMatch(LINK_IN_LETTER);
    expect(first).toContain("Your access ended on 11 March 2027.");
    expect(first).toContain("Your account has no password yet.");
    expect(first).not.toContain("renews by itself");
    expect(first).not.toContain("still has no password on");
    expect(second).toContain("Your access ended on 11 March 2027.");
    expect(second).not.toMatch(LINK_IN_LETTER);
  });
});
