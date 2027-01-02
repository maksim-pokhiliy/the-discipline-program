import { use } from "react";

import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GridSuspense, LeadFormModal } from "@app/lib/components/ui";
import { type SiteData } from "@app/lib/site";
import { ContactFormSection } from "@app/modules/contact/sections";
import { acceptRequest, answerRequestsWith, type } from "@app/test/forms";
import { renderHeaderAt } from "@app/test/language-switch";
import { buildProduct, CONTACT_FORM_WORDS } from "@app/test/page-data.fixtures";
import { languageOf } from "@app/test/queries";
import { renderOnSite } from "@app/test/render";
import {
  ENGLISH_CHROME,
  inUkrainian,
  UKRAINIAN_CHROME,
  UKRAINIAN_LANGUAGE,
  UKRAINIAN_SITE,
  UKRAINIAN_SITE_IN_ENGLISH_WORDS,
} from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const ENGLISH_OPTION = { slug: "endurance", title: "Endurance", servedLocale: "en" };
const UKRAINIAN_OPTION = { slug: "strength", title: "Сила", servedLocale: "uk" };

const sendContactForm = async (site: SiteData, errorMessage?: string): Promise<void> => {
  renderOnSite(
    <ContactFormSection
      form={{ ...CONTACT_FORM_WORDS, errorMessage }}
      programOptions={[]}
      servedLocale="uk"
    />,
    site,
  );
  type(CONTACT_FORM_WORDS.fieldLabels.name, "Олена");
  type(CONTACT_FORM_WORDS.fieldLabels.contact, "+380");
  type(CONTACT_FORM_WORDS.fieldLabels.message, "Добрий день");
  await press(CONTACT_FORM_WORDS.submitLabel);
};

const press = async (label: string): Promise<void> => {
  const button = screen.getByRole("button", { name: label });

  await waitFor(() => {
    expect(button).toBeEnabled();
  });
  fireEvent.click(button);
};

beforeEach(() => {
  vi.restoreAllMocks();
  answerRequestsWith(acceptRequest);
});

describe("what a Ukrainian page says aloud", () => {
  it("is the stored loading word while the programs are on their way", () => {
    const never = new Promise<string>(() => undefined);
    const Programs = () => use(never);

    renderOnSite(
      <GridSuspense>
        <Programs />
      </GridSuspense>,
      UKRAINIAN_SITE,
    );

    expect(
      screen.getByText(UKRAINIAN_CHROME.navigation.words.loadingLabel.text),
    ).toBeInTheDocument();
  });

  it.each(["en", "uk"])(
    "is each program in the language of its own title in the list of a form served in %s",
    (servedLocale) => {
      renderOnSite(
        <ContactFormSection
          form={CONTACT_FORM_WORDS}
          programOptions={[ENGLISH_OPTION, UKRAINIAN_OPTION]}
          servedLocale={servedLocale}
        />,
        UKRAINIAN_SITE,
      );
      fireEvent.mouseDown(
        screen.getByRole("combobox", { name: new RegExp(CONTACT_FORM_WORDS.fieldLabels.program) }),
      );

      expect(languageOf(screen.getByRole("option", { name: ENGLISH_OPTION.title }))).toBe("en");
      expect(languageOf(screen.getByRole("option", { name: UKRAINIAN_OPTION.title }))).toBeNull();
    },
  );

  it("is the name of the language in its own language in an English header", () => {
    renderHeaderAt("/uk", UKRAINIAN_SITE_IN_ENGLISH_WORDS);

    const button = screen.getByRole("button", {
      name: new RegExp(ENGLISH_CHROME.navigation.words.languageSwitchLabel.text),
    });

    expect(languageOf(button)).toBe("en");
    expect(languageOf(within(button).getByText(UKRAINIAN_LANGUAGE.name))).toBe("uk");
  });
});

describe("the failure of the contact form", () => {
  beforeEach(() => {
    answerRequestsWith(() => Promise.reject(new Error("Synthetic failure")));
  });

  it("is marked as English when only the lead form's English message is there", async () => {
    await sendContactForm(UKRAINIAN_SITE_IN_ENGLISH_WORDS);

    const { text } = ENGLISH_CHROME.leadForm.words.errorMessage;

    expect(languageOf(await screen.findByText(text))).toBe("en");
  });

  it("carries no mark when it is the section's own", async () => {
    await sendContactForm(UKRAINIAN_SITE_IN_ENGLISH_WORDS, CONTACT_FORM_WORDS.errorMessage);

    expect(languageOf(await screen.findByText(CONTACT_FORM_WORDS.errorMessage))).toBeNull();
  });
});

describe("the thanks after a sent form", () => {
  it("are a status in the contact form", async () => {
    await sendContactForm(UKRAINIAN_SITE);

    expect(await screen.findByRole("status")).toHaveTextContent(CONTACT_FORM_WORDS.successMessage);
  });

  it("are a status in the lead form", async () => {
    const { words } = UKRAINIAN_CHROME.leadForm;

    renderOnSite(
      <LeadFormModal
        product={buildProduct()}
        dismissLabel={inUkrainian("Закрити")}
        open
        onClose={() => undefined}
      />,
      UKRAINIAN_SITE,
    );
    type(words.contactLabel.text, "+380");
    await press(words.submitLabel.text);

    expect(await screen.findByRole("status")).toHaveTextContent(words.successMessage.text);
  });
});
