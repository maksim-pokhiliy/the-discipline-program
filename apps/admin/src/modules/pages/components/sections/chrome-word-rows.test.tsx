import { screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { type SectionSchemaKey } from "@repo/contracts/cms/pages";

import { clickButton, typeInto } from "@app/test/interactions";
import { UKRAINIAN_LOCALE } from "@app/test/locale.fixtures";

import { makeLocalizedSectionRow, makeSectionRow, renderSectionEditor } from "../../pages.fixtures";

type WordRow = { section: SectionSchemaKey; field: string; label: string };

const WORD_ROWS: WordRow[] = [
  { section: "site:navigation", field: "loadingLabel", label: "Loading Indicator" },
  { section: "site:navigation", field: "skipToContentLabel", label: "Skip Link" },
  { section: "site:footer", field: "originLabel", label: "Origin Statement" },
  { section: "contact:form", field: "nameRequiredMessage", label: "Missing Name Message" },
  { section: "contact:form", field: "messageRequiredMessage", label: "Missing Message Text" },
];

describe("the editor rows of the new words", () => {
  it.each(WORD_ROWS)("saves $field typed in the row $label", async ({ section, field, label }) => {
    const onSave = vi.fn();

    renderSectionEditor(makeSectionRow(section, {}), onSave);
    typeInto(label, "Typed by the coach");
    clickButton("Update Section");

    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith({
      section,
      data: expect.objectContaining({ [field]: "Typed by the coach" }),
    });
  });

  it.each(WORD_ROWS)(
    "shows the English $field beside its translation in the row $label",
    ({ section, field, label }) => {
      renderSectionEditor(makeLocalizedSectionRow(section), vi.fn(), UKRAINIAN_LOCALE);

      expect(screen.getByLabelText(label)).toHaveValue(`Localized ${field}`);
      expect(screen.getByText(new RegExp(`English ${field}`))).toBeInTheDocument();
    },
  );
});
