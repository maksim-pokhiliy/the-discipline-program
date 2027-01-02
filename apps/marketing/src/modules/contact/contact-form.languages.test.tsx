import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ContactPageContent } from "@app/modules/contact";
import { ContactFormSection } from "@app/modules/contact/sections";
import { leave } from "@app/test/forms";
import { buildContactPage, CONTACT_FORM_WORDS } from "@app/test/page-data.fixtures";
import { languageOf, languagesIn } from "@app/test/queries";
import { renderOnSite } from "@app/test/render";
import { ENGLISH_SITE, UKRAINIAN_SITE } from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const PROGRAM_OPTIONS = [
  { slug: "strength", title: "Сила", servedLocale: "uk" },
  { slug: "endurance", title: "Endurance", servedLocale: "en" },
];

const FORM_WITHOUT_LABELS = {
  title: CONTACT_FORM_WORDS.title,
  submitLabel: CONTACT_FORM_WORDS.submitLabel,
};

const openPrograms = (label: string): void => {
  fireEvent.mouseDown(screen.getByRole("combobox", { name: new RegExp(label) }));
};

const optionLanguage = (title: string): string | null =>
  languageOf(screen.getByText(title, { selector: '[role="option"], [role="option"] *' }));

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("the English words behind the contact form", () => {
  it.each(["Name", "Email or phone", "Program", "Message"])(
    "label the field %s, marked, on a Ukrainian page without stored labels",
    (label) => {
      renderOnSite(
        <ContactFormSection form={FORM_WITHOUT_LABELS} programOptions={[]} servedLocale="uk" />,
        UKRAINIAN_SITE,
      );

      expect(languageOf(screen.getByText(label, { selector: "label, label *" }))).toBe("en");
    },
  );

  it.each([
    { field: "Name", line: "Name is required" },
    { field: "Message", line: "Message is required" },
  ])("say, marked, that the field $field is empty", async ({ field, line }) => {
    renderOnSite(
      <ContactFormSection form={FORM_WITHOUT_LABELS} programOptions={[]} servedLocale="uk" />,
      UKRAINIAN_SITE,
    );
    leave(field);

    expect(languageOf(await screen.findByText(line))).toBe("en");
  });
});

describe("the programs to choose from", () => {
  it("mark the English one alone on a Ukrainian page", () => {
    renderOnSite(
      <ContactPageContent
        data={{ ...buildContactPage("uk"), programOptions: PROGRAM_OPTIONS }}
        locale="uk"
      />,
      UKRAINIAN_SITE,
    );
    openPrograms(CONTACT_FORM_WORDS.fieldLabels.program);

    expect(optionLanguage("Endurance")).toBe("en");
    expect(optionLanguage("Сила")).toBeNull();
  });

  it("carry no mark on the English page", () => {
    renderOnSite(
      <ContactPageContent
        data={{
          ...buildContactPage("en"),
          programOptions: PROGRAM_OPTIONS.map((option) => ({ ...option, servedLocale: "en" })),
        }}
        locale="en"
      />,
      ENGLISH_SITE,
    );
    openPrograms(CONTACT_FORM_WORDS.fieldLabels.program);

    expect(screen.getAllByRole("option")).toHaveLength(2);
    expect(languagesIn(document.body)).toEqual([]);
  });
});
