import { describe, expect, it } from "vitest";

import { renderEmail } from "../render";
import { readLetter, textsOfOtherLanguages } from "../test/letter-reading";

import { addressLinkEmail, type AddressLinkEmailProps } from "./address-link";

const URL = "https://platform.example.test/invite/synthetic-token?lang=uk";
const ADDRESS = "anna@example.com";
const WORDMARK = "THE DISCIPLINE PROGRAM";

const LETTERS = {
  en: {
    subject: "Your account has a new email",
    named: "Hi Anna,",
    plain: "Hi,",
    changed: `Your account at The Discipline Program is now linked to ${ADDRESS}.`,
    setPassword:
      "Your account has no password yet. Set it with the button below, and you can sign in.",
    button: "Set your password",
    copyLink: "Or copy this link:",
    smallPrint:
      "This invitation link expires in 72 hours. If you did not expect this email, you can safely ignore it.",
    footer: "The Discipline Program · This is an automated message.",
  },
  uk: {
    subject: "Новий email твого акаунта",
    named: "Привіт, Anna!",
    plain: "Привіт!",
    changed: `Твій акаунт у The Discipline Program тепер прив’язано до ${ADDRESS}.`,
    setPassword: "В акаунті ще немає пароля. Натисни кнопку нижче, встанови його, і зможеш увійти.",
    button: "Встановити пароль",
    copyLink: "Або скопіюй це посилання:",
    smallPrint:
      "Посилання діє 72 години. Якщо цей лист прийшов помилково, просто не зважай на нього.",
    footer: "The Discipline Program · Це автоматичний лист.",
  },
} as const;

const LANGUAGES = ["en", "uk"] as const;

const render = (props: Partial<AddressLinkEmailProps> = {}) =>
  renderEmail(addressLinkEmail, {
    inviteUrl: URL,
    address: ADDRESS,
    recipientName: "Anna",
    expiresInHours: 72,
    ...props,
  });

const placesIn = (text: string, pieces: string[]): number[] =>
  pieces.map((piece) => text.indexOf(piece));

describe.each(LANGUAGES)("the letter about a new address with a link, in %s", (language) => {
  const words = LETTERS[language];

  it("has these words, this button and this small print, and no others", async () => {
    const letter = readLetter(await render({ language }));

    expect(letter).toEqual({
      language,
      subject: words.subject,
      preview: words.subject,
      heading: [words.subject],
      lines: [
        WORDMARK,
        words.named,
        words.changed,
        words.setPassword,
        words.copyLink,
        words.smallPrint,
        words.footer,
      ],
      links: [
        { href: URL, words: words.button },
        { href: URL, words: URL },
      ],
    });
  });

  it("says the same in the plain text, in the same order", async () => {
    const { text } = await render({ language });
    const places = placesIn(text, [
      words.named,
      words.changed,
      words.setPassword,
      words.button,
      words.copyLink,
      words.smallPrint,
    ]);

    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((one, other) => one - other));
    expect(text).toContain(URL);
  });

  it("has no word of another language", async () => {
    expect(textsOfOtherLanguages(await render({ language }), language)).toEqual([]);
  });

  it("greets nobody by name when there is none", async () => {
    const letter = await render({ language, recipientName: null });

    expect(readLetter(letter).lines).toContain(words.plain);
    expect(`${letter.html}${letter.text}`).not.toMatch(/undefined|null/);
  });
});

describe("the letter about a new address with a link", () => {
  it.each([undefined, "pl", "constructor"])(
    "is the English one when its language is %s",
    async (language) => {
      expect(await render(language === undefined ? {} : { language })).toEqual(
        await render({ language: "en" }),
      );
    },
  );

  it("is no invitation", async () => {
    const { subject, html, text } = await render({ language: "en" });

    expect(`${subject}${html}${text}`).not.toMatch(/been invited/);
    expect(text).not.toContain("join The Discipline Program");
  });

  it("escapes the address in the HTML and shows it as it is in the text", async () => {
    const address = '"a&b"<i>@example.com';
    const letter = await render({ language: "en", address });

    expect(letter.html).toContain("&lt;i&gt;@example.com");
    expect(letter.html).not.toContain("<i>");
    expect(letter.text).toContain(address);
    expect(letter.subject).not.toContain("@");
  });
});
