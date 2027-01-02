import { describe, expect, it } from "vitest";

import {
  CONTACT_CONSTANTS,
  createContactSubmissionSchema,
  createLeadSubmissionSchema,
} from "../entities/cms/contact";

const CONTACT_REQUIRED = "Phone, Telegram, or other contact is required";
const LIGATURE = "\ufb03";
const LIGATURE_NORMALIZED = "ffi";
const LIMIT = CONTACT_CONSTANTS.MAX_CONTACT_LENGTH;
const FIELDS = ["name", "contact", "program", "message"];

const SCHEMAS = [
  { submission: "contact submission", schema: createContactSubmissionSchema },
  { submission: "program lead", schema: createLeadSubmissionSchema },
];

const submissionWith = (overrides: Record<string, string>) => ({
  name: "Олена",
  contact: "olena@example.com",
  program: "strength",
  message: "Добрий день",
  ...overrides,
});

describe.each(SCHEMAS)("the contact of a $submission", ({ schema }) => {
  const issuesOf = (contact: string) =>
    schema
      .safeParse(submissionWith({ contact }))
      .error?.issues.map(({ path, message }) => ({ path, message }));

  it.each([
    { left: "spaces alone", contact: "   " },
    { left: "a no-break space alone", contact: "\u00a0" },
    { left: "zero-width characters alone", contact: "\u200b\u200d\ufeff" },
    { left: "spaces between zero-width characters", contact: "\u200b \u200b" },
    { left: "an empty string", contact: "" },
  ])("is refused as an empty one when it is $left", ({ contact }) => {
    expect(issuesOf(contact)).toEqual([{ path: ["contact"], message: CONTACT_REQUIRED }]);
  });

  it.each([
    { typed: "spaces", contact: "  olena@example.com  ", stored: "olena@example.com" },
    { typed: "no-break spaces", contact: "\u00a0@olena\u00a0", stored: "@olena" },
    { typed: "zero-width characters", contact: "\u200b 1 \u200b", stored: "1" },
  ])("is stored without the $typed around it", ({ contact, stored }) => {
    expect(schema.parse(submissionWith({ contact }))).toEqual(submissionWith({ contact: stored }));
  });

  it("is accepted at the limit even when it grows under normalization", () => {
    const { contact } = schema.parse(submissionWith({ contact: LIGATURE.repeat(LIMIT) }));

    expect(contact).toBe(LIGATURE_NORMALIZED.repeat(LIMIT));
  });

  it.each([
    { added: "a zero-width character", contact: `\u200b${"1".repeat(LIMIT)}` },
    { added: "a space", contact: ` ${"1".repeat(LIMIT)}` },
  ])("is refused over the limit as typed, when only $added makes it so", ({ contact }) => {
    expect(contact).toHaveLength(LIMIT + 1);
    expect(issuesOf(contact)?.map(({ path }) => path)).toEqual([["contact"]]);
  });
});

describe.each(SCHEMAS)("the texts of a $submission", ({ schema }) => {
  describe.each(FIELDS)("in the field %s", (field) => {
    it.each([
      "Олена <olena@example.com> +380",
      "<olena@example.com>",
      "<https://t.me/olena>",
      "a < b > c",
      "<b>@olena</b>",
      "<script>alert(1)</script>",
      "<style>p{}</style>",
    ])("come out as they were typed: %s", (text) => {
      expect(schema.parse(submissionWith({ [field]: text }))).toEqual(
        submissionWith({ [field]: text }),
      );
    });

    it.each([
      { change: "without a control character", text: "Оле\u0007на", stored: "Олена" },
      { change: "without a zero-width character", text: "Оле\u200bна", stored: "Олена" },
      { change: "normalized", text: LIGATURE, stored: LIGATURE_NORMALIZED },
    ])("come out $change", ({ text, stored }) => {
      expect(schema.parse(submissionWith({ [field]: text }))).toEqual(
        submissionWith({ [field]: stored }),
      );
    });
  });

  it("keep the tabs and the line breaks of a message", () => {
    const message = "a\tb\r\nc\n\nd";

    expect(schema.parse(submissionWith({ message }))).toEqual(submissionWith({ message }));
  });

  it.each(["name", "program", "message"])("keep the spaces around a %s", (field) => {
    expect(schema.parse(submissionWith({ [field]: " a " }))).toEqual(
      submissionWith({ [field]: " a " }),
    );
  });

  it.each(["name", "message"])("let a %s pass that the cleaning empties", (field) => {
    expect(schema.parse(submissionWith({ [field]: "\u200b" }))).toEqual(
      submissionWith({ [field]: "" }),
    );
  });
});
