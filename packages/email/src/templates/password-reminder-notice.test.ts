import { describe, expect, it } from "vitest";

import { renderEmail } from "../render";
import { LINK, LINK_URL, PROFILE_URL } from "../test/letter-facts";
import { readLetter, textsOfOtherLanguages } from "../test/letter-reading";

import { subscriptionNoticeEmail } from "./subscription-notice";
import { type PasswordReminderNoticeFacts, passwordReminderWording } from "./subscription-wording";

const TITLE = "Strength Block";
const ENDS_AT = new Date("2027-03-21T12:00:00.000Z");
const WORDMARK = "THE DISCIPLINE PROGRAM";

const renderReminder = (facts: Partial<PasswordReminderNoticeFacts>, language?: string) =>
  renderEmail(subscriptionNoticeEmail, {
    ...passwordReminderWording({ productTitle: TITLE, accessEndsAt: ENDS_AT, ...facts }, language),
    ...(language === undefined ? {} : { language }),
    profileUrl: PROFILE_URL,
    passwordLink: { ...LINK, expiresAt: ENDS_AT },
  });

describe("the letter that reminds of the password", () => {
  it.each([
    ["no language", undefined],
    ["English", "en"],
    ["a language without words", "pl"],
  ])("is English for %s", async (_name, language) => {
    const subject = `Set your password by 21 March 2027: ${TITLE}`;
    const letter = await renderReminder({}, language);

    expect(readLetter(letter)).toEqual({
      language: "en",
      subject,
      preview: subject,
      heading: [subject],
      lines: [
        WORDMARK,
        "Hi,",
        `${TITLE} is paid until 21 March 2027, 14:00 Kyiv time. If your account still has no password on 21 March 2027, the subscription will not renew.`,
        "Your account has no password yet. Set it with the button below, and you can sign in.",
        "Or copy this link:",
        "This link works for 72 hours, until 21 March 2027, 14:00 Kyiv time. If you ask for a new letter, this link stops working. If you did not expect this email, you can safely ignore it.",
        "The Discipline Program · This is an automated message.",
      ],
      links: [
        { href: LINK_URL, words: "Set your password" },
        { href: LINK_URL, words: LINK_URL },
      ],
    });
  });

  it("is Ukrainian for a reader of Ukrainian", async () => {
    const title = "База сили";
    const subject = `Встанови пароль до 21 березня 2027: ${title}`;
    const letter = await renderReminder({ productTitle: title }, "uk");

    expect(readLetter(letter)).toEqual({
      language: "uk",
      subject,
      preview: subject,
      heading: [subject],
      lines: [
        WORDMARK,
        "Привіт!",
        `Програму «${title}» оплачено до 21 березня 2027, 14:00 за Києвом. Якщо до 21 березня 2027 пароля не буде, підписка не продовжиться.`,
        "В акаунті ще немає пароля. Натисни кнопку нижче, встанови його, і зможеш увійти.",
        "Або скопіюй це посилання:",
        "Посилання діє 72 години, до 21 березня 2027, 14:00 за Києвом. Якщо попросиш новий лист, це посилання перестане діяти. Якщо цей лист прийшов помилково, просто не зважай на нього.",
        "The Discipline Program · Це автоматичний лист.",
      ],
      links: [
        { href: LINK_URL, words: "Встановити пароль" },
        { href: LINK_URL, words: LINK_URL },
      ],
    });
    expect(textsOfOtherLanguages(letter, "uk")).toEqual([]);
  });

  it("names the day and the hour of an end after midnight in Kyiv", () => {
    const accessEndsAt = new Date("2027-03-20T22:30:00.000Z");
    const { subject, paragraphs } = passwordReminderWording({ productTitle: TITLE, accessEndsAt });

    expect(subject).toBe(`Set your password by 21 March 2027: ${TITLE}`);
    expect(paragraphs[0]).toBe(
      `${TITLE} is paid until 21 March 2027, 00:30 Kyiv time. If your account still has no password on 21 March 2027, the subscription will not renew.`,
    );
  });

  it("escapes a title with markup in html and leaves it plain in the subject", async () => {
    const title = "<b>Strength</b> & Core";
    const { subject, html, text } = await renderReminder({ productTitle: title });

    expect(subject).toBe(`Set your password by 21 March 2027: ${title}`);
    expect(html).toContain("&lt;b&gt;Strength&lt;/b&gt; &amp; Core is paid until");
    expect(html).not.toContain("<b>Strength</b>");
    expect(text).toContain(`${title} is paid until`);
  });
});
