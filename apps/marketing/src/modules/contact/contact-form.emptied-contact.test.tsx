import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type SiteData } from "@app/lib/site";
import { ContactFormSection } from "@app/modules/contact/sections";
import {
  acceptRequest,
  answerRequestsWith,
  fieldNamed,
  leave,
  lineUnder,
  readSentRequests,
  type,
} from "@app/test/forms";
import { CONTACT_FORM_WORDS } from "@app/test/page-data.fixtures";
import { settle } from "@app/test/queries";
import { renderOnSite } from "@app/test/render";
import {
  ENGLISH_CHROME,
  ENGLISH_SITE,
  UKRAINIAN_CHROME,
  UKRAINIAN_SITE,
} from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const { fieldLabels } = CONTACT_FORM_WORDS;
const ADDRESS_IN_BRACKETS = "<olena@example.com>";
const SPACES = "   ";
const UKRAINIAN_LINE = UKRAINIAN_CHROME.leadForm.words.contactRequiredMessage.text;
const ENGLISH_LINE = ENGLISH_CHROME.leadForm.words.contactRequiredMessage.text;

const submitButton = (): HTMLElement =>
  screen.getByRole("button", { name: CONTACT_FORM_WORDS.submitLabel });

const renderFilledForm = (site: SiteData, contact: string): void => {
  renderOnSite(
    <ContactFormSection form={CONTACT_FORM_WORDS} programOptions={[]} servedLocale={site.locale} />,
    site,
  );
  type(fieldLabels.name, "Олена");
  type(fieldLabels.message, "Добрий день");
  type(fieldLabels.contact, contact);
};

const submitWithoutTheButton = (): void => {
  const form = fieldNamed(fieldLabels.contact).closest("form");

  expect(form).toBeInTheDocument();
  fireEvent.submit(form ?? document.body);
};

beforeEach(() => {
  vi.restoreAllMocks();
  answerRequestsWith(acceptRequest);
});

describe("a contact of which the cleaning leaves nothing", () => {
  it.each([
    { typed: "spaces alone", contact: SPACES, site: UKRAINIAN_SITE },
    { typed: "a no-break space alone", contact: "\u00a0", site: UKRAINIAN_SITE },
    { typed: "zero-width characters alone", contact: "\u200b\u200d", site: UKRAINIAN_SITE },
    { typed: "spaces alone in English", contact: SPACES, site: ENGLISH_SITE },
  ])("holds the button and sends nothing: $typed", async ({ contact, site }) => {
    renderFilledForm(site, contact);
    await settle();

    expect(submitButton()).toBeDisabled();

    submitWithoutTheButton();
    await settle();

    expect(readSentRequests()).toEqual([]);
  });

  it.each([
    { language: "Ukrainian", site: UKRAINIAN_SITE, line: UKRAINIAN_LINE },
    { language: "English", site: ENGLISH_SITE, line: ENGLISH_LINE },
  ])("shows the required line in $language once the field is left", async ({ site, line }) => {
    renderFilledForm(site, SPACES);
    await settle();

    expect(lineUnder(fieldLabels.contact)).toBe("");

    leave(fieldLabels.contact);

    await waitFor(() => {
      expect(lineUnder(fieldLabels.contact)).toBe(line);
    });
    expect(submitButton()).toBeDisabled();
  });

  it("is sent once it is corrected, an address in angle brackets as typed", async () => {
    renderFilledForm(UKRAINIAN_SITE, SPACES);
    leave(fieldLabels.contact);

    await waitFor(() => {
      expect(lineUnder(fieldLabels.contact)).toBe(UKRAINIAN_LINE);
    });

    type(fieldLabels.contact, ADDRESS_IN_BRACKETS);

    await waitFor(() => {
      expect(lineUnder(fieldLabels.contact)).toBe("");
      expect(submitButton()).toBeEnabled();
    });
    fireEvent.click(submitButton());

    await waitFor(() => {
      expect(readSentRequests()).toEqual([
        {
          path: "/api/public/contact",
          body: {
            name: "Олена",
            contact: ADDRESS_IN_BRACKETS,
            program: "",
            message: "Добрий день",
          },
        },
      ]);
    });
  });
});
