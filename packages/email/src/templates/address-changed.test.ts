import { describe, expect, it } from "vitest";

import { renderEmail } from "../render";
import { readLetter, textsOfOtherLanguages } from "../test/letter-reading";

import { addressChangedEmail, type AddressChangedEmailProps } from "./address-changed";

const SIGN_IN_URL = "https://platform.example.test/login?lang=uk";
const ADDRESS = "anna@example.com";
const WORDMARK = "THE DISCIPLINE PROGRAM";

const LETTERS = {
  en: {
    subject: "Your account has a new email",
    named: "Hi Anna,",
    plain: "Hi,",
    changed: `Your account at The Discipline Program is now linked to ${ADDRESS}.`,
    samePassword: "Use this email to sign in from now on. Your password is the same.",
    unknownPassword:
      "If you do not know the password, choose “Forgot password?” on the sign-in page and set a new one.",
    button: "Sign in",
    copyLink: "Or copy this link:",
    notExpected: "If you did not expect this email, you can safely ignore it.",
    footer: "The Discipline Program · This is an automated message.",
  },
  uk: {
    subject: "Новий email твого акаунта",
    named: "Привіт, Anna!",
    plain: "Привіт!",
    changed: `Твій акаунт у The Discipline Program тепер прив’язано до ${ADDRESS}.`,
    samePassword: "Відтепер входь із цим email. Пароль той самий.",
    unknownPassword:
      "Якщо не знаєш пароля, натисни «Не пам’ятаєш пароль?» на сторінці входу і встанови новий.",
    button: "Увійти",
    copyLink: "Або скопіюй це посилання:",
    notExpected: "Якщо цей лист прийшов помилково, просто не зважай на нього.",
    footer: "The Discipline Program · Це автоматичний лист.",
  },
} as const;

const LANGUAGES = ["en", "uk"] as const;

const render = (props: Partial<AddressChangedEmailProps> = {}) =>
  renderEmail(addressChangedEmail, {
    signInUrl: SIGN_IN_URL,
    address: ADDRESS,
    recipientName: "Anna",
    ...props,
  });

describe.each(LANGUAGES)(
  "the letter about a new address of an account with a password, in %s",
  (language) => {
    const words = LETTERS[language];

    it("has these words and the way to the sign-in, and no others", async () => {
      expect(readLetter(await render({ language }))).toEqual({
        language,
        subject: words.subject,
        preview: words.subject,
        heading: [words.subject],
        lines: [
          WORDMARK,
          words.named,
          words.changed,
          words.samePassword,
          words.unknownPassword,
          words.copyLink,
          words.notExpected,
          words.footer,
        ],
        links: [
          { href: SIGN_IN_URL, words: words.button },
          { href: SIGN_IN_URL, words: SIGN_IN_URL },
        ],
      });
    });

    it("has no button, no link and no forgotten password without a page to sign in", async () => {
      const letter = await render({ language, signInUrl: null });

      expect(readLetter(letter)).toEqual({
        language,
        subject: words.subject,
        preview: words.subject,
        heading: [words.subject],
        lines: [
          WORDMARK,
          words.named,
          words.changed,
          words.samePassword,
          words.notExpected,
          words.footer,
        ],
        links: [],
      });
      expect(letter.text).not.toContain("http");
    });

    it("says the same in the plain text, in the same order", async () => {
      const { text } = await render({ language });
      const places = [
        words.named,
        words.changed,
        words.samePassword,
        words.unknownPassword,
        SIGN_IN_URL,
        words.copyLink,
        words.notExpected,
      ].map((piece) => text.indexOf(piece));

      expect(places).not.toContain(-1);
      expect(places).toEqual([...places].sort((one, other) => one - other));
    });

    it("has no word of another language", async () => {
      expect(textsOfOtherLanguages(await render({ language }), language)).toEqual([]);
    });

    it("greets nobody by name when there is none", async () => {
      const letter = await render({ language, recipientName: null });

      expect(readLetter(letter).lines).toContain(words.plain);
      expect(`${letter.html}${letter.text}`).not.toMatch(/undefined|null/);
    });
  },
);

describe("the letter about a new address of an account with a password", () => {
  it.each([undefined, "pl", "constructor"])(
    "is the English one when its language is %s",
    async (language) => {
      expect(await render(language === undefined ? {} : { language })).toEqual(
        await render({ language: "en" }),
      );
    },
  );

  it("escapes the address in the HTML and shows it as it is in the text", async () => {
    const address = '"a&b"<i>@example.com';
    const letter = await render({ language: "en", address });

    expect(letter.html).toContain("&lt;i&gt;@example.com");
    expect(letter.html).not.toContain("<i>");
    expect(letter.text).toContain(address);
    expect(letter.subject).not.toContain("@");
  });
});
