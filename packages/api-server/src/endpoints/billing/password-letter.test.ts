import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createBillingFixtureIds } from "../../test/billing-helpers";
import { type BillingObservers, observeBilling, textOf } from "../../test/billing-observers";
import { payCharges, runOf } from "../../test/billing-run-fixtures";
import { createFakeEmail, failedWith, SENT } from "../../test/fake-email";
import { payInvoice, refundInvoice } from "../../test/fake-payment";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createInvitingCoach,
  createLink,
  createOrderStandWithoutPassword,
  LINK_LIFE_MS,
  listLinksOf,
  listLiveLinksOf,
  PASSWORD_HASH,
  setPassword,
} from "../../test/order-fixtures";
import {
  buyAsAthlete,
  buyAsStranger,
  LINK_IN_LETTER,
  linkIn,
  PLATFORM_URL,
  sendLetters,
} from "../../test/order-flows";
import { listEmailsOf } from "../../test/owed-email-fixtures";
import { listOwedEmails } from "../../test/owed-email-reads";
import { createInvoicedPurchase, type InvoicedPurchase } from "../../test/payment-fixtures";
import { MS_PER_DAY, MS_PER_HOUR, MS_PER_MINUTE, PURCHASE_NOW } from "../../test/purchase-stand";
import { after, createRenewingSubscription } from "../../test/renewal-fixtures";
import { iamInviteTokenApi } from "../iam/invite-token";

const NEW_PASSWORD = "a new password 27";
const TODAYS_BUTTON = "Open your profile";
const PASSWORD_BUTTON = "Set your password";

const ids = createBillingFixtureIds();

let observers: BillingObservers;

beforeEach(() => {
  observers = observeBilling();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

describe("a payment of an account without a password", () => {
  it("owes one letter and one live link that ends with it, and kills the link of a coach", async () => {
    const stand = await createOrderStandWithoutPassword(ids);
    const { buyer, clock } = stand;
    const coach = await createInvitingCoach(ids);

    await createLink(buyer.id, {
      createdAt: after(clock.now(), -MS_PER_HOUR),
      createdByAdminId: coach.id,
    });

    const { purchase } = await buyAsAthlete(stand);
    const endsAt = after(clock.now(), LINK_LIFE_MS);

    expect(await listLiveLinksOf(buyer.id)).toMatchObject([
      { createdByAdminId: null, createdAt: clock.now(), expiresAt: endsAt },
    ]);
    expect(await listLinksOf(buyer.id)).toHaveLength(2);
    expect(await listOwedEmails(buyer.id)).toMatchObject([
      { kind: "ACTIVE", eventKey: `active:${purchase.id}`, lapsesAt: endsAt },
    ]);
  });

  it("sends the letter with the link, which sets the password", async () => {
    const stand = await createOrderStandWithoutPassword(ids);
    const { buyer, onSale } = stand;

    await buyAsAthlete(stand);

    const [letter, ...others] = await sendLetters(stand, createFakeEmail());
    const text = letter?.email.text ?? "";

    expect(text).toMatch(LINK_IN_LETTER);
    expect(text).toContain(PASSWORD_BUTTON);
    expect(text).not.toContain(TODAYS_BUTTON);
    expect(letter?.to).toEqual({ email: buyer.email });
    expect(letter?.email.subject).toBe(`Payment received: ${onSale.product.title}`);
    expect(others).toEqual([]);

    await iamInviteTokenApi.consume(linkIn({ text }), { password: NEW_PASSWORD });

    const { password } = await cleanupRaw.user.findUniqueOrThrow({ where: { id: buyer.id } });

    expect(password).toEqual(expect.any(String));
  });

  it("tells the amount, the end, the next charge and until when the link works", async () => {
    const stand = await createOrderStandWithoutPassword(ids);
    const { onSale } = stand;

    await buyAsAthlete(stand, { autoRenew: true });

    const [letter] = await sendLetters(stand, createFakeEmail());
    const lines = [
      "Hi,",
      `We received your payment of 1,200 UAH for ${onSale.product.title}.`,
      "Your access lasts until 7 April 2027. It renews by itself, and the next charge is on 7 April 2027.",
      "Your account has no password yet. Set it with the button below, and you can sign in.",
      "This link works for 72 hours, until 13 March 2027, 14:00 Kyiv time. If you ask for a new letter, this link stops working. If you did not expect this email, you can safely ignore it.",
    ];

    expect(lines.filter((line) => letter?.email.text.includes(line) !== true)).toEqual([]);
  });

  it("sends the same letter byte for byte at every try", async () => {
    const stand = await createOrderStandWithoutPassword(ids);
    const mail = createFakeEmail();

    await buyAsAthlete(stand);
    mail.answerNext(
      failedWith(429, "rate_limit_exceeded"),
      failedWith(500, "internal_server_error"),
      failedWith(null, "connection_lost"),
      SENT,
    );

    for (const pauseMs of [11 * MS_PER_MINUTE, 11 * MS_PER_MINUTE, MS_PER_HOUR, MS_PER_HOUR]) {
      await sendLetters(stand, mail);
      stand.clock.advance(pauseMs);
    }

    expect(mail.sent[0]?.email.text).toMatch(LINK_IN_LETTER);
    expect(mail.sent).toHaveLength(4);
    expect(mail.sent).toEqual(mail.sent.map(() => mail.sent[0]));
    expect(await listLinksOf(stand.buyer.id)).toHaveLength(1);
  });

  it("keeps the link out of the tables and of the log", async () => {
    const stand = await createOrderStandWithoutPassword(ids);
    const { buyer } = stand;
    const { purchase } = await buyAsAthlete(stand);
    const [letter] = await sendLetters(stand, createFakeEmail());

    expect(letter?.email.text).toMatch(LINK_IN_LETTER);

    const plainToken = linkIn({ text: letter?.email.text ?? "" });
    const kept = textOf([
      observers.lines,
      observers.reports,
      await listEmailsOf(buyer.id),
      await listLinksOf(buyer.id),
      await cleanupRaw.purchase.findMany({ where: { id: purchase.id } }),
      await cleanupRaw.billingWebhookEvent.findMany({ where: { purchaseId: purchase.id } }),
    ]);

    expect(plainToken).toMatch(/^[\w-]{43}$/);
    expect(kept).not.toContain(plainToken);
  });
});

describe("the letter of an account that has a password", () => {
  it("is today's and has no link", async () => {
    const stand = await createOrderStandWithoutPassword(ids);

    await setPassword(stand.buyer.id);
    await buyAsAthlete(stand);

    const [letter] = await sendLetters(stand, createFakeEmail());

    expect(letter?.email.text).toContain(TODAYS_BUTTON);
    expect(letter?.email.text).not.toMatch(LINK_IN_LETTER);
    expect(await listLinksOf(stand.buyer.id)).toEqual([]);
  });

  it("is today's when the password was set between the payment and the sending", async () => {
    const stand = await createOrderStandWithoutPassword(ids);

    await buyAsAthlete(stand);

    const [link] = await listLiveLinksOf(stand.buyer.id);

    await setPassword(stand.buyer.id);

    const [letter] = await sendLetters(stand, createFakeEmail());

    expect(link).toBeDefined();
    expect(letter?.email.text).toContain(TODAYS_BUTTON);
    expect(letter?.email.text).not.toMatch(LINK_IN_LETTER);
  });
});

describe("a renewal of an account without a password", () => {
  it("does not happen, and brings the letter about it and no link", async () => {
    const stand = await createOrderStandWithoutPassword(ids);

    await createRenewingSubscription(stand);
    payCharges(stand);
    await runOf(stand);

    expect(await listOwedEmails(stand.buyer.id)).toMatchObject([{ kind: "NO_PASSWORD" }]);
    expect(await listLinksOf(stand.buyer.id)).toEqual([]);
  });
});

describe("a second payment before the first letter has left", () => {
  it("sends both letters, the link in the second only, and that link works", async () => {
    const stand = await createOrderStandWithoutPassword(ids);
    const first = await buyAsAthlete(stand);

    stand.clock.advance(MS_PER_MINUTE);

    const second = await buyAsAthlete(stand);
    const letters = await sendLetters(stand, createFakeEmail());
    const letterOf = ({ purchase }: InvoicedPurchase) =>
      letters.find(({ idempotencyKey }) => idempotencyKey === `active:${purchase.id}`)?.email.text;

    expect(letterOf(second)).toMatch(LINK_IN_LETTER);
    expect(letterOf(first)).toContain(TODAYS_BUTTON);
    expect(letterOf(first)).not.toMatch(LINK_IN_LETTER);
    expect(letters).toHaveLength(2);
    await expect(
      iamInviteTokenApi.validate(linkIn({ text: letterOf(second) ?? "" })),
    ).resolves.toMatchObject({ email: stand.buyer.email });
  });
});

const ONE_DAY = { periodCount: 1, periodUnit: "DAY" } as const;

const learnLate = async (password: string | null) => {
  const stand = await createOrderStandWithoutPassword(ids);

  await cleanupRaw.user.update({ where: { id: stand.buyer.id }, data: { password } });

  const { invoice } = await createInvoicedPurchase(stand, ONE_DAY);

  payInvoice(invoice, stand.clock.now());
  stand.clock.advance(2 * MS_PER_DAY);
  await stand.webhook.receive(stand.payment.tell(invoice));

  return { stand, letters: await sendLetters(stand, createFakeEmail()) };
};

describe("a payment whose period is over when it is learnt of", () => {
  it("still brings the letter to an account without a password, and says when the access ended", async () => {
    const { stand, letters } = await learnLate(null);

    expect(letters.map(({ email }) => email.text)).toEqual([
      expect.stringContaining("Your access ended on 11 March 2027."),
    ]);
    expect(letters[0]?.email.text).toMatch(LINK_IN_LETTER);
    expect(await listEmailsOf(stand.buyer.id)).toMatchObject([
      { lapsesAt: after(stand.clock.now(), LINK_LIFE_MS), outcome: "SENT" },
    ]);
  });

  it("brings nothing to an account with a password", async () => {
    const { letters } = await learnLate(PASSWORD_HASH);

    expect(letters).toEqual([]);
  });
});

type Later = [
  name: string,
  data: Parameters<typeof cleanupRaw.subscription.updateMany>[0]["data"],
  sentence: string,
];

const LATER: Later[] = [
  [
    "cancelled",
    { status: "CANCELED", canceledAt: PURCHASE_NOW },
    "Your access lasts until 7 April 2027. Your subscription stays cancelled, so there will be no further charge.",
  ],
  [
    "in the grace",
    {
      status: "PAST_DUE",
      currentPeriodEnd: after(PURCHASE_NOW, -MS_PER_HOUR),
      graceEndsAt: new Date("2027-03-12T11:00:00.000Z"),
    },
    "Your access lasts until 12 March 2027, 13:00 Kyiv time.",
  ],
  [
    "not renewing any more",
    { autoRenew: false },
    "Your access lasts until 7 April 2027. It does not renew by itself.",
  ],
];

describe("the letter with a link after the subscription has changed", () => {
  it.each(LATER)("tells it as it stands at the sending: %s", async (_name, data, sentence) => {
    const stand = await createOrderStandWithoutPassword(ids);

    await buyAsAthlete(stand, { autoRenew: true });
    await cleanupRaw.subscription.updateMany({ where: { userId: stand.buyer.id }, data });

    const texts = (await sendLetters(stand, createFakeEmail())).map(({ email }) => email.text);

    expect(texts).toEqual([expect.stringContaining(sentence)]);
    expect(texts[0]).toMatch(LINK_IN_LETTER);
  });

  it("does not leave after a full refund", async () => {
    const stand = await createOrderStandWithoutPassword(ids);
    const { invoice } = await buyAsAthlete(stand);
    const [link] = await listLiveLinksOf(stand.buyer.id);

    refundInvoice(invoice, stand.clock.now());
    await stand.webhook.receive(stand.payment.tell(invoice));

    expect(link).toBeDefined();
    expect(await sendLetters(stand, createFakeEmail())).toEqual([]);
    expect(await listEmailsOf(stand.buyer.id)).toMatchObject([{ outcome: "LAPSED" }]);
  });

  it("does not leave when its link has ended before", async () => {
    const stand = await createOrderStandWithoutPassword(ids);

    await buyAsAthlete(stand);

    const [link] = await listLiveLinksOf(stand.buyer.id);

    stand.clock.advance(LINK_LIFE_MS);

    expect(link).toBeDefined();
    expect(await sendLetters(stand, createFakeEmail())).toEqual([]);
    expect(await listEmailsOf(stand.buyer.id)).toMatchObject([{ outcome: "LAPSED" }]);
  });
});

describe("the letter of a stranger's payment", () => {
  it("goes to the address of the order and does not use the name that was typed", async () => {
    const stand = await createOrderStandWithoutPassword(ids);
    const { email, account } = await buyAsStranger(stand, { name: "Zoreslava Typed" });
    const letters = await sendLetters(stand, createFakeEmail());

    expect(letters).toMatchObject([{ to: { email } }]);
    expect(textOf(letters)).toContain(`${PLATFORM_URL}/invite/`);
    expect(textOf(letters)).not.toContain("Zoreslava");
    expect(account.name).toBe("Zoreslava Typed");
  });
});
