import { screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ContactFormSection } from "@app/modules/contact/sections";
import { acceptRequest, answerRequestsWith, leave, lineUnder, type } from "@app/test/forms";
import { CONTACT_FORM_WORDS } from "@app/test/page-data.fixtures";
import { settle } from "@app/test/queries";
import { renderOnSite } from "@app/test/render";
import { UKRAINIAN_CHROME, UKRAINIAN_SITE } from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const { fieldLabels } = CONTACT_FORM_WORDS;

const REQUIRED_FIELDS = [
  { field: fieldLabels.name, line: CONTACT_FORM_WORDS.nameRequiredMessage },
  {
    field: fieldLabels.contact,
    line: UKRAINIAN_CHROME.leadForm.words.contactRequiredMessage.text,
  },
  { field: fieldLabels.message, line: CONTACT_FORM_WORDS.messageRequiredMessage },
];

const submitButton = (): HTMLElement =>
  screen.getByRole("button", { name: CONTACT_FORM_WORDS.submitLabel });

beforeEach(() => {
  vi.restoreAllMocks();
  answerRequestsWith(acceptRequest);
  renderOnSite(
    <ContactFormSection form={CONTACT_FORM_WORDS} programOptions={[]} servedLocale="uk" />,
    UKRAINIAN_SITE,
  );
});

describe("the required fields of the contact form", () => {
  it.each(REQUIRED_FIELDS)(
    "show their line after the field $field was left empty and not before",
    async ({ field, line }) => {
      expect(lineUnder(field)).toBe("");
      expect(screen.queryByText(line)).not.toBeInTheDocument();

      leave(field);

      await waitFor(() => {
        expect(lineUnder(field)).toBe(line);
      });

      type(field, "я");

      await waitFor(() => {
        expect(lineUnder(field)).toBe("");
      });

      type(field, "");

      await waitFor(() => {
        expect(lineUnder(field)).toBe(line);
      });
    },
  );

  it("say nothing while the visitor only looks at the form", async () => {
    await settle();

    expect(submitButton()).toBeDisabled();
    REQUIRED_FIELDS.forEach(({ field }) => {
      expect(lineUnder(field)).toBe("");
    });
  });

  it("let the form go with one character in each", async () => {
    type(fieldLabels.name, "я");
    type(fieldLabels.contact, "1");
    await settle();

    expect(submitButton()).toBeDisabled();

    type(fieldLabels.message, "т");

    await waitFor(() => {
      expect(submitButton()).toBeEnabled();
    });
  });
});
