import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { renderEmail } from "../render";

import { type SubscriptionNotice, subscriptionNoticeEmail } from "./subscription-notice";
import {
  activeWording,
  canceledWording,
  chargeFailedWording,
  closedWording,
  endsSoonWording,
  lastDayWording,
  type NewcomerNoticeFacts,
  newcomerWording,
  programClosedWording,
  renewedWording,
} from "./subscription-wording";

const PROFILE_URL = "https://platform.example.test/athlete/profile";
const LINK_URL = "https://platform.example.test/invite/synthetic-link-of-the-letter";
const TITLE = "Strength Base";
const LINK = /<a\b[^>]*\bhref="([^"]*)"[^>]*>(.*?)<\/a>/gs;
const TAG = /<[^>]*>/g;
const MSO_ONLY = /<!--\[if mso\]>.*?<!\[endif\]-->/gs;
const COMMENT = /<!--.*?-->/gs;
const PASSWORD_SENTENCE =
  "Your account has no password yet. Set it with the button below, and you can sign in.";
const SMALL_PRINT =
  "This link works for 72 hours, until 3 January 2027, 14:05 Kyiv time. If you ask for a new letter, this link stops working. If you did not expect this email, you can safely ignore it.";

const FACTS: NewcomerNoticeFacts = {
  productTitle: TITLE,
  amountCents: 150_000,
  currency: "UAH",
  accessEndsAt: new Date("2027-01-28T12:05:00.000Z"),
  nextChargeAt: new Date("2027-01-28T12:05:00.000Z"),
  isCanceled: false,
  isInGrace: false,
  isAccessOver: false,
};

const PASSWORD_LINK = {
  url: LINK_URL,
  expiresInHours: 72,
  expiresAt: new Date("2027-01-03T12:05:00.000Z"),
};

const renderNewcomer = (
  facts: Partial<NewcomerNoticeFacts> = {},
  link: Partial<typeof PASSWORD_LINK> = {},
) =>
  renderEmail(subscriptionNoticeEmail, {
    ...newcomerWording({ ...FACTS, ...facts }),
    profileUrl: PROFILE_URL,
    passwordLink: { ...PASSWORD_LINK, ...link },
  });

const wordsOf = (html: string): string =>
  html.split(MSO_ONLY).join("").split(COMMENT).join("").split(TAG).join(" ").split(/\s+/).join(" ");

const countOf = (whole: string, part: string): number => whole.split(part).length - 1;

describe("the letter with a link to set the password", () => {
  it("says who, what was paid, until when and what to do, in this order, in html and in text", async () => {
    const { subject, html, text } = await renderNewcomer();
    const parts = [
      "Hi,",
      `We received your payment of 1,500 UAH for ${TITLE}.`,
      "Your access lasts until 28 January 2027. It renews by itself, and the next charge is on 28 January 2027.",
      PASSWORD_SENTENCE,
      "Set your password",
      LINK_URL,
      SMALL_PRINT,
    ];

    expect(subject).toBe(`Payment received: ${TITLE}`);

    for (const whole of [wordsOf(html), text]) {
      expect(parts.filter((part) => !whole.includes(part))).toEqual([]);
      expect(countOf(whole, PASSWORD_SENTENCE)).toBe(1);
      expect(whole).not.toContain("Open your profile");
    }

    const places = [...parts.slice(0, 4), SMALL_PRINT].map((part) => text.indexOf(part));

    expect(places).toEqual([...places].sort((one, other) => one - other));
  });

  it("leads by the button and by the address in full to the link and nowhere else", async () => {
    const { html, text } = await renderNewcomer();
    const links = [...html.matchAll(LINK)].map(([, href, words = ""]) => ({
      href,
      words: words.split(MSO_ONLY).join("").split(TAG).join("").trim(),
    }));

    expect(links).toEqual([
      { href: LINK_URL, words: "Set your password" },
      { href: LINK_URL, words: LINK_URL },
    ]);
    expect(`${html}${text}`).not.toContain(PROFILE_URL);
  });

  it.each<[string, Partial<NewcomerNoticeFacts>, string]>([
    [
      "renews",
      {},
      "Your access lasts until 28 January 2027. It renews by itself, and the next charge is on 28 January 2027.",
    ],
    [
      "does not renew",
      { nextChargeAt: null },
      "Your access lasts until 28 January 2027. It does not renew by itself.",
    ],
    [
      "is cancelled",
      { nextChargeAt: null, isCanceled: true },
      "Your access lasts until 28 January 2027. Your subscription stays cancelled, so there will be no further charge.",
    ],
    [
      "is in the grace",
      { isInGrace: true, nextChargeAt: null },
      "Your access lasts until 28 January 2027, 14:05 Kyiv time.",
    ],
    [
      "is over",
      { isAccessOver: true, nextChargeAt: null },
      "Your access ended on 28 January 2027.",
    ],
  ])("tells of a period that %s", async (_name, facts, sentence) => {
    const { html, text } = await renderNewcomer(facts);

    for (const whole of [wordsOf(html), text]) {
      expect(whole).toContain(sentence);
      expect(whole).toContain(PASSWORD_SENTENCE);
    }

    const lines = text.split(/\n+/).map((line) => line.trim());

    expect(lines).toContain(sentence);
  });

  it("tells the hours it is given", async () => {
    const { text } = await renderNewcomer(
      {},
      { expiresInHours: 48, expiresAt: new Date("2027-07-01T09:30:00.000Z") },
    );

    expect(text).toContain("This link works for 48 hours, until 1 July 2027, 12:30 Kyiv time.");
    expect(text).not.toContain("72");
  });

  it("escapes a title with markup in html and leaves it plain in the subject and the text", async () => {
    const title = "<b>Strength</b> & Core";
    const { subject, html, text } = await renderNewcomer({ productTitle: title });

    expect(html).toContain("for &lt;b&gt;Strength&lt;/b&gt; &amp; Core.");
    expect(html).not.toContain("<b>Strength</b>");
    expect(subject).toBe(`Payment received: ${title}`);
    expect(text).toContain(`for ${title}.`);
  });
});

const GRACE_ENDS_AT = new Date("2027-01-30T12:05:00.000Z");
const REPEAT_AT = new Date("2027-01-29T12:05:00.000Z");

const TODAYS_LETTERS = {
  ACTIVE: activeWording(FACTS),
  RENEWED: renewedWording(FACTS),
  CHARGE_FAILED: chargeFailedWording({
    productTitle: TITLE,
    graceEndsAt: GRACE_ENDS_AT,
    repeatAt: REPEAT_AT,
    hasCard: true,
  }),
  LAST_DAY: lastDayWording({
    productTitle: TITLE,
    graceEndsAt: GRACE_ENDS_AT,
    hasCard: true,
    hasRetryLeft: true,
  }),
  CLOSED: closedWording({ productTitle: TITLE, canBuyAgain: true }),
  CANCELED: canceledWording({
    productTitle: TITLE,
    accessEndsAt: FACTS.accessEndsAt,
    isAccessOver: false,
  }),
  ENDS_SOON: endsSoonWording({
    productTitle: TITLE,
    accessEndsAt: FACTS.accessEndsAt,
    canBuyAgain: true,
  }),
  PROGRAM_CLOSED: programClosedWording({
    productTitle: TITLE,
    accessEndsAt: FACTS.accessEndsAt,
    isInGrace: false,
    isAccessOver: false,
  }),
};

const DIGESTS_OF_TODAY = {
  ACTIVE: { html: "ea2a81b418df1d3b", text: "4d2ff101e18edef5" },
  RENEWED: { html: "ca7fedaea2b7f5b9", text: "4a6d96a404bca2e9" },
  CHARGE_FAILED: { html: "2b4ef963d1499cbf", text: "0d254dade663ea8f" },
  LAST_DAY: { html: "5aa5eff9846a076e", text: "3e705fb68ffb20f5" },
  CLOSED: { html: "643e7bd29ac366e9", text: "5aea29bd40e840bf" },
  CANCELED: { html: "86afc0561a9cbc26", text: "9540003f287ef790" },
  ENDS_SOON: { html: "12a4e9462ea279a5", text: "baa93c336226d753" },
  PROGRAM_CLOSED: { html: "979f554423338a0d", text: "b0dbf87dfa26f73c" },
};

const digestOf = (whole: string): string =>
  createHash("sha256").update(whole).digest("hex").slice(0, 16);

const digestsOf = async (notice: SubscriptionNotice) => {
  const { html, text } = await renderEmail(subscriptionNoticeEmail, notice);

  return { html: digestOf(html), text: digestOf(text) };
};

describe("the eight letters without a link", () => {
  it("are byte for byte what they were before there was one, in html and in text", async () => {
    const digests: Record<string, Awaited<ReturnType<typeof digestsOf>>> = {};

    for (const [kind, wording] of Object.entries(TODAYS_LETTERS)) {
      digests[kind] = await digestsOf({ ...wording, profileUrl: PROFILE_URL });
    }

    expect(digests).toEqual(DIGESTS_OF_TODAY);
  });
});
