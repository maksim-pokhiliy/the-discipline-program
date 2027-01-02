import { describe, expect, it } from "vitest";

import { renderEmail } from "../render";
import { readLetter, withoutMarks } from "../test/letter-reading";

import {
  contactNotificationEmail,
  type ContactNotificationEmailProps,
} from "./contact-notification";

const SUBJECT = "New message from the site";
const PREVIEW = "A visitor wrote through the contact form.";
const TEXT =
  "A visitor sent a message through the contact form of the site. Answer them by the contact below: a reply to this email does not reach them.";
const WORDMARK = "THE DISCIPLINE PROGRAM";
const FOOTER = "The Discipline Program · This is an automated message.";
const LONGEST_MESSAGE = 2_000;

const VISITOR = {
  name: "Vasylyna Visitor",
  contact: "@vasylyna",
  program: "strength-base",
  message: "I want to train.",
};

const render = (props: Partial<ContactNotificationEmailProps> = {}) =>
  renderEmail(contactNotificationEmail, { ...VISITOR, recipientName: "Denys", ...props });

const rulesIn = (html: string): number => html.match(/<hr\b/g)?.length ?? 0;

describe("the letter about a message", () => {
  it("has these words and these rows, in this order", async () => {
    expect(readLetter(await render())).toEqual({
      language: "en",
      subject: SUBJECT,
      preview: PREVIEW,
      heading: [SUBJECT],
      lines: [
        WORDMARK,
        "Hi Denys,",
        TEXT,
        "Name: Vasylyna Visitor",
        "Contact: @vasylyna",
        "Program: strength-base",
        "Message: I want to train.",
        FOOTER,
      ],
      links: [],
    });
  });

  it("says the same in the plain text", async () => {
    const { text } = await render();
    const places = [
      "Hi Denys,",
      TEXT,
      "Name: Vasylyna Visitor",
      "Contact: @vasylyna",
      "Program: strength-base",
      "Message: I want to train.",
    ].map((piece) => text.indexOf(piece));

    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((one, other) => one - other));
  });

  it("greets a head coach without a name", async () => {
    const { html, text, subject } = await render({ recipientName: null });

    expect(readLetter({ subject, html, text }).lines).toContain("Hi,");
    expect(`${html}${text}`).not.toMatch(/undefined|null/);
  });

  it("has the subject and the preview of every other visitor", async () => {
    const other = readLetter(
      await render({ name: "Another", contact: "other@example.com", program: "x", message: "y" }),
    );

    expect([other.subject, other.preview]).toEqual([SUBJECT, PREVIEW]);
  });
});

const ROWS = [
  ["name", "Name:"],
  ["contact", "Contact:"],
  ["program", "Program:"],
  ["message", "Message:"],
] as const;

const EMPTY = [
  ["null", null],
  ["empty", ""],
  ["only spaces", "  \n "],
] as const;

const WITHOUT = ROWS.flatMap(([field, label]) =>
  EMPTY.map(([kind, value]) => ({ field, label, kind, value })),
);

describe("a row of the letter about a message", () => {
  it.each(WITHOUT)("is not there when it is $kind: $field", async ({ field, label, value }) => {
    const letter = await render({ [field]: value });
    const shown = ROWS.filter(([, other]) => letter.text.includes(other)).map(([, other]) => other);

    expect(shown).toEqual(ROWS.map(([, other]) => other).filter((other) => other !== label));
    expect(readLetter(letter).lines.filter((line) => line.startsWith(label))).toEqual([]);
  });

  it("has a line above the message, and no line without a message", async () => {
    const [full, empty] = [await render(), await render({ message: null })];

    expect(rulesIn(full.html) - rulesIn(empty.html)).toBe(1);
  });
});

const BREAKS = [
  ["LF", "\n"],
  ["CRLF", "\r\n"],
  ["CR", "\r"],
] as const;

describe("the message in the letter", () => {
  it.each(BREAKS)("keeps its lines and its empty lines: %s", async (_name, end) => {
    const { html, text } = await render({ message: ["one", "two", "", "four"].join(end) });

    expect(withoutMarks(html)).toContain("one<br/>two<br/><br/>four");
    expect(text).toContain("Message: one\ntwo\n\nfour");
  });

  it("is there whole at the longest length", async () => {
    const message = "0123456789".repeat(LONGEST_MESSAGE / 10);
    const { html, text } = await render({ message });

    expect(html).toContain(message);
    expect(text).toContain(message);
  });

  it("shows markup as text", async () => {
    const markup = '<b onclick="x()">bold</b> & <a href="https://evil.example">here</a>';
    const letter = await render({ message: markup, name: markup });

    expect(letter.html).toContain("&lt;b onclick=");
    expect(letter.html).not.toContain("<b onclick");
    expect(readLetter(letter).links).toEqual([]);
    expect(letter.text).toContain(`Message: ${markup}`);
    expect(letter.text).toContain(`Name: ${markup}`);
  });
});
