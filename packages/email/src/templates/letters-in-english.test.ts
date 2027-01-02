import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { type RenderedEmail, renderEmail } from "../render";
import {
  CHARGED_AT,
  ENDING,
  ENDS_AT,
  FAILED,
  LINK,
  LINK_URL,
  NEWCOMER,
  PAID,
  PROFILE_URL,
  PROGRAMS_URL,
  RESET_URL,
} from "../test/letter-facts";
import { readLetter, textsOfOtherLanguages, withoutMarks } from "../test/letter-reading";

import { invitationEmail } from "./invitation";
import { leadNotificationEmail } from "./lead-notification";
import { passwordResetEmail } from "./password-reset";
import { subscriptionNoticeEmail } from "./subscription-notice";
import {
  activeWording,
  canceledWording,
  chargeFailedWording,
  closedWording,
  endsSoonWording,
  type NewcomerNoticeFacts,
  newcomerWording,
  type NoPasswordNoticeFacts,
  noPasswordWording,
  programClosedWording,
  renewedWording,
} from "./subscription-wording";

const productTitle = "Strength Block";
const GREETING = "Hi,";
const WORDMARK = "THE DISCIPLINE PROGRAM";
const FOOTER = "The Discipline Program · This is an automated message.";
const COPY_LINK = "Or copy this link:";
const SET_PASSWORD =
  "Your account has no password yet. Set it with the button below, and you can sign in.";
const SMALL_PRINT_OF_LINK =
  "This link works for 72 hours, until 1 July 2027, 12:30 Kyiv time. If you ask for a new letter, this link stops working. If you did not expect this email, you can safely ignore it.";

const digestOf = (whole: string): string =>
  createHash("sha256").update(whole).digest("hex").slice(0, 16);

const digestsOf = ({ html, text }: RenderedEmail) => ({
  html: digestOf(withoutMarks(html)),
  text: digestOf(text),
});

const renderInvitation = (recipientName: string | null, language?: string) =>
  renderEmail(invitationEmail, {
    inviteUrl: "https://platform.example.test/invite/synthetic-token",
    recipientName,
    expiresInHours: 72,
    ...(language === undefined ? {} : { language }),
  });

const renderReset = (recipientName: string | null, language?: string) =>
  renderEmail(passwordResetEmail, {
    resetUrl: "https://platform.example.test/reset-password/synthetic-token",
    recipientName,
    expiresInHours: 1,
    ...(language === undefined ? {} : { language }),
  });

const LANGUAGES_THAT_READ_ENGLISH: [name: string, language: string | undefined][] = [
  ["no language", undefined],
  ["English", "en"],
  ["a language without words", "pl"],
  ["a word every object knows", "constructor"],
];

describe.each(LANGUAGES_THAT_READ_ENGLISH)(
  "the letters of the account for %s",
  (_name, language) => {
    it("are the ones of before, to the character", async () => {
      const letters = {
        invitation: digestsOf(await renderInvitation("Olha", language)),
        invitationWithoutName: digestsOf(await renderInvitation(null, language)),
        reset: digestsOf(await renderReset("Olha", language)),
        resetWithoutName: digestsOf(await renderReset(null, language)),
      };

      expect(letters).toEqual({
        invitation: { html: "5eb8ccedf6faf1f4", text: "c49f340dc31ef99e" },
        invitationWithoutName: { html: "9c0efb412e2bdfbb", text: "ea51e89db059aaa3" },
        reset: { html: "dce73beb7eb0b2ce", text: "a7c3fab12b9e5a19" },
        resetWithoutName: { html: "6220c5fdaee80f8a", text: "d542db218bc3e23b" },
      });
    });
  },
);

describe("the letter about a lead", () => {
  it("is the one of before, to the byte", async () => {
    const { subject, html, text } = await renderEmail(leadNotificationEmail, {
      program: "Base",
      contact: "lead@example.test",
      message: "Hello <b>",
      recipientName: "Coach",
    });

    expect({ subject, html: digestOf(html), text: digestOf(text) }).toEqual({
      subject: "New program lead",
      html: "bba3492de1949d21",
      text: "4ffa5d8526e7ddac",
    });
  });
});

const renderNewcomer = (facts: Partial<NewcomerNoticeFacts>, language?: string) =>
  renderEmail(subscriptionNoticeEmail, {
    ...newcomerWording({ ...NEWCOMER, productTitle, ...facts }, language),
    ...(language === undefined ? {} : { language }),
    profileUrl: PROFILE_URL,
    passwordLink: LINK,
  });

const RECEIVED = "We received your payment of 1,000 UAH for Strength Block.";

const linesOfNewcomer = (rest: string[]): string[] => [
  WORDMARK,
  GREETING,
  RECEIVED,
  ...rest,
  COPY_LINK,
  SMALL_PRINT_OF_LINK,
  FOOTER,
];

describe("an English letter with a link to set the password", () => {
  it.each([
    ["no language", undefined],
    ["English", "en"],
  ])("says what happens without one when it renews: %s", async (_name, language) => {
    const letter = await renderNewcomer({ nextChargeAt: CHARGED_AT }, language);

    expect(readLetter(letter)).toEqual({
      language: "en",
      subject: "Payment received: Strength Block",
      preview: "Payment received: Strength Block",
      heading: ["Payment received: Strength Block"],
      lines: linesOfNewcomer([
        "Your access lasts until 29 January 2027. It renews by itself, and the next charge is on 30 January 2027.",
        SET_PASSWORD,
        "If your account still has no password on 30 January 2027, the subscription will not renew.",
      ]),
      links: [
        { href: LINK_URL, words: "Set your password" },
        { href: LINK_URL, words: LINK_URL },
      ],
    });
    expect(textsOfOtherLanguages(letter, "en")).toEqual([]);
    expect(textsOfOtherLanguages(letter, "uk")).toContain("Your access lasts until");
  });

  it.each<[string, Partial<NewcomerNoticeFacts>, string]>([
    [
      "for one period",
      { nextChargeAt: null },
      "Your access lasts until 29 January 2027. It does not renew by itself.",
    ],
    [
      "of a cancelled one",
      { nextChargeAt: CHARGED_AT, isCanceled: true },
      "Your access lasts until 29 January 2027. Your subscription stays cancelled, so there will be no further charge.",
    ],
    [
      "in the grace",
      { nextChargeAt: CHARGED_AT, isInGrace: true },
      "Your access lasts until 29 January 2027, 14:05 Kyiv time.",
    ],
    [
      "of an access that is over",
      { nextChargeAt: CHARGED_AT, isAccessOver: true },
      "Your access ended on 29 January 2027.",
    ],
  ])("says nothing of it %s", async (_name, facts, sentence) => {
    expect(readLetter(await renderNewcomer(facts)).lines).toEqual(
      linesOfNewcomer([sentence, SET_PASSWORD]),
    );
  });
});

const NOT_RENEWED =
  "Your subscription to Strength Block did not renew, because your account had no password when the paid period ended. We did not take any money for a new period.";
const BUY_AGAIN = "To come back, buy it again on the site.";
const IN_GRACE = { isInGrace: true, isAccessOver: false };
const OVER = { isInGrace: false, isAccessOver: true };

const renderNoPassword = (facts: Partial<NoPasswordNoticeFacts>, language?: string) =>
  renderEmail(subscriptionNoticeEmail, {
    ...noPasswordWording(
      { ...OVER, productTitle, accessEndsAt: ENDS_AT, canBuyAgain: true, ...facts },
      language,
    ),
    ...(language === undefined ? {} : { language }),
    profileUrl: PROFILE_URL,
    programsUrl: PROGRAMS_URL,
  });

describe("an English letter about a renewal that stopped without a password", () => {
  it.each<[string, Partial<NoPasswordNoticeFacts>, string[]]>([
    [
      "over, on sale",
      { ...OVER, canBuyAgain: true },
      ["Your access ended on 29 January 2027.", BUY_AGAIN],
    ],
    [
      "over, not on sale",
      { ...OVER, canBuyAgain: false },
      ["Your access ended on 29 January 2027."],
    ],
    [
      "in the grace, on sale",
      { ...IN_GRACE, canBuyAgain: true },
      ["Your access lasts until 29 January 2027, 14:05 Kyiv time.", BUY_AGAIN],
    ],
    [
      "in the grace, not on sale",
      { ...IN_GRACE, canBuyAgain: false },
      ["Your access lasts until 29 January 2027, 14:05 Kyiv time."],
    ],
  ])("%s", async (_name, facts, rest) => {
    const letter = await renderNoPassword(facts);

    expect(readLetter(letter)).toEqual({
      language: "en",
      subject: "Not renewed: Strength Block",
      preview: "Not renewed: Strength Block",
      heading: ["Not renewed: Strength Block"],
      lines: [WORDMARK, GREETING, NOT_RENEWED, ...rest, COPY_LINK, FOOTER],
      links: [
        { href: PROGRAMS_URL, words: "See the programs" },
        { href: PROGRAMS_URL, words: PROGRAMS_URL },
      ],
    });
    expect(textsOfOtherLanguages(letter, "en")).toEqual([]);
  });

  it("is the same letter for a language without words", async () => {
    expect(await renderNoPassword({}, "pl")).toEqual(await renderNoPassword({}));
  });
});

describe("a wording for a language without words", () => {
  it("is the English one, whatever the letter", () => {
    const facts = { ...PAID, productTitle };
    const failed = { ...FAILED, productTitle, hasCard: true };
    const ending = { ...ENDING, productTitle, canBuyAgain: true, isAccessOver: false };
    const wordingsIn = (...language: [string?]) => [
      activeWording(facts, ...language),
      renewedWording(facts, ...language),
      chargeFailedWording(failed, ...language),
      closedWording(ending, ...language),
      canceledWording(ending, ...language),
      endsSoonWording(ending, ...language),
      programClosedWording({ ...ending, isInGrace: false }, ...language),
    ];

    expect(wordingsIn("pl")).toEqual(wordingsIn());
    expect(wordingsIn("en")).toEqual(wordingsIn());
  });
});

describe("the address of the button", () => {
  it.each([
    ["the link before the programs", { passwordLink: LINK, programsUrl: PROGRAMS_URL }, LINK_URL],
    ["the programs before the profile", { programsUrl: PROGRAMS_URL }, PROGRAMS_URL],
    ["the profile where nothing else is given", {}, PROFILE_URL],
  ])("is %s, and the line under it copies the same", async (_name, addresses, url) => {
    const letter = await renderEmail(subscriptionNoticeEmail, {
      subject: "Subject",
      paragraphs: ["Paragraph"],
      profileUrl: PROFILE_URL,
      ...addresses,
    });
    const { links } = readLetter(letter);

    expect(links.map(({ href }) => href)).toEqual([url, url]);
    expect(links[1]?.words).toBe(url);
  });
});

const ODD_TITLE = "{date} $& $1 {program} «Base» <b>x</b> & Co";
const ODD_TITLE_IN_HTML = "{date} $&amp; $1 {program} «Base» &lt;b&gt;x&lt;/b&gt; &amp; Co";

describe("a title with signs in it", () => {
  it.each([
    [
      "uk",
      `Доступ закінчується 29 січня 2027: ${ODD_TITLE}`,
      `Доступ до «${ODD_TITLE}» закінчується 29 січня 2027. Автоматично доступ не продовжиться.`,
    ],
    [
      "en",
      `Ending on 29 January 2027: ${ODD_TITLE}`,
      `Your access to ${ODD_TITLE} ends on 29 January 2027. It does not renew by itself.`,
    ],
  ])("stands in a letter as it is: %s", async (language, subject, paragraph) => {
    const letter = await renderEmail(subscriptionNoticeEmail, {
      ...endsSoonWording({ ...ENDING, productTitle: ODD_TITLE, canBuyAgain: false }, language),
      language,
      profileUrl: PROFILE_URL,
    });

    expect(readLetter(letter)).toMatchObject({ subject, heading: [subject] });
    expect(readLetter(letter).lines).toContain(paragraph);
    expect(letter.text).toContain(paragraph);
    expect(letter.html).toContain(ODD_TITLE_IN_HTML);
    expect(letter.html).not.toContain("<b>x</b>");
  });
});

describe("a name with signs in it", () => {
  it.each([
    ["uk", "Привіт, {name} $& <i>!"],
    ["en", "Hi {name} $& <i>,"],
  ])("stands in the greeting as it is: %s", async (language, greeting) => {
    const letter = await renderEmail(passwordResetEmail, {
      resetUrl: RESET_URL,
      recipientName: "{name} $& <i>",
      expiresInHours: 1,
      language,
    });

    expect(readLetter(letter).lines).toContain(greeting);
    expect(letter.text).toContain(greeting);
    expect(letter.html).not.toContain("<i>");
  });
});
