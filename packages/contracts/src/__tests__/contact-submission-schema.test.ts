import { describe, expect, it } from "vitest";

import { CONTACT_CONSTANTS, createContactSubmissionSchema } from "../entities/cms/contact";

const CONTACT_REQUIRED = "Phone, Telegram, or other contact is required";
const LIGATURE = "\ufb03";
const LIGATURE_NORMALIZED = "ffi";
const LIMIT = CONTACT_CONSTANTS.MAX_CONTACT_LENGTH;

const submissionWith = (overrides: Record<string, string>) => ({
  name: "Олена",
  contact: "olena@example.com",
  program: "strength",
  message: "Добрий день",
  ...overrides,
});

const issuesOf = (overrides: Record<string, string>) =>
  createContactSubmissionSchema
    .safeParse(submissionWith(overrides))
    .error?.issues.map(({ path, message }) => ({ path, message }));

describe("the contact of a contact submission", () => {
  it.each([
    { left: "a tag-like address", contact: "<olena@example.com>" },
    { left: "tags alone", contact: "<b></b><br>" },
    { left: "a script alone", contact: "<script>alert(1)</script>" },
    { left: "zero-width characters alone", contact: "\u200b\u200d\ufeff" },
    { left: "an empty string", contact: "" },
  ])("is refused as an empty one when it is $left", ({ contact }) => {
    expect(issuesOf({ contact })).toEqual([{ path: ["contact"], message: CONTACT_REQUIRED }]);
  });

  it.each([
    { contact: "olena@example.com", cleaned: "olena@example.com" },
    { contact: "Олена <olena@example.com> +380", cleaned: "Олена  +380" },
    { contact: "<b>@olena</b>", cleaned: "@olena" },
    { contact: "\u200b1", cleaned: "1" },
  ])("is accepted and cleaned while something is left of it: $cleaned", ({ contact, cleaned }) => {
    expect(createContactSubmissionSchema.parse(submissionWith({ contact }))).toEqual(
      submissionWith({ contact: cleaned }),
    );
  });

  it("is accepted at the limit even when it grows under normalization", () => {
    const { contact } = createContactSubmissionSchema.parse(
      submissionWith({ contact: LIGATURE.repeat(LIMIT) }),
    );

    expect(contact).toBe(LIGATURE_NORMALIZED.repeat(LIMIT));
  });

  it("is refused over the limit as typed, however short it is once cleaned", () => {
    const contact = `<b>${"1".repeat(LIMIT - 2)}`;

    expect(contact).toHaveLength(LIMIT + 1);
    expect(issuesOf({ contact })?.map(({ path }) => path)).toEqual([["contact"]]);
  });
});

describe("the other texts of a contact submission", () => {
  it.each(["name", "message"])("let a %s pass that the cleaning empties", (field) => {
    expect(
      createContactSubmissionSchema.parse(submissionWith({ [field]: "<b></b>\u200b" })),
    ).toEqual(submissionWith({ [field]: "" }));
  });
});
