import { type ReactElement } from "react";

import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { LeadFormModal } from "@app/lib/components/ui";
import { type SiteData } from "@app/lib/site";
import { ContactFormSection } from "@app/modules/contact/sections";
import {
  acceptRequest,
  answerRequestsWith,
  fieldNamed,
  lineUnder,
  readSentRequests,
  type,
} from "@app/test/forms";
import { buildProduct, CONTACT_FORM_WORDS } from "@app/test/page-data.fixtures";
import { renderOnSite } from "@app/test/render";
import {
  ENGLISH_CHROME,
  ENGLISH_SITE,
  inEnglish,
  UKRAINIAN_CHROME,
  UKRAINIAN_SITE,
} from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

type FormCase = {
  form: string;
  render: (site: SiteData) => ReactElement;
  name: string;
  contact: string;
  message: string;
  submit: string;
};

const NO_BREAK_SPACE = "\u00a0";
const LIMIT = 2000;
const UKRAINIAN_LIMIT = `2${NO_BREAK_SPACE}000`;

const ignore = (): void => undefined;

const { words } = UKRAINIAN_CHROME.leadForm;

const CONTACT_FORM: FormCase = {
  form: "contact form",
  render: ({ locale }) => (
    <ContactFormSection form={CONTACT_FORM_WORDS} programOptions={[]} servedLocale={locale} />
  ),
  name: CONTACT_FORM_WORDS.fieldLabels.name,
  contact: CONTACT_FORM_WORDS.fieldLabels.contact,
  message: CONTACT_FORM_WORDS.fieldLabels.message,
  submit: CONTACT_FORM_WORDS.submitLabel,
};

const LEAD_FORM: FormCase = {
  form: "lead form",
  render: () => (
    <LeadFormModal
      product={buildProduct()}
      dismissLabel={inEnglish("Close")}
      open
      onClose={ignore}
    />
  ),
  name: words.nameLabel.text,
  contact: words.contactLabel.text,
  message: words.messageLabel.text,
  submit: words.submitLabel.text,
};

const counterUnder = (label: string): string | null =>
  lineUnder(label).includes("/") ? lineUnder(label) : null;

beforeEach(() => {
  vi.restoreAllMocks();
  answerRequestsWith(acceptRequest);
});

describe.each([CONTACT_FORM, LEAD_FORM])(
  "the limits of the $form",
  ({ render, name, contact, message, submit }) => {
    it("keep the first 2,000 characters of a longer paste, and the form can be sent", async () => {
      renderOnSite(render(UKRAINIAN_SITE), UKRAINIAN_SITE);
      type(name, "Олена");
      type(contact, "+380");
      type(message, `${"т".repeat(LIMIT)}я`);

      await waitFor(() => {
        expect(fieldNamed(message)).toHaveValue("т".repeat(LIMIT));
      });
      expect(counterUnder(message)).toBe(`${UKRAINIAN_LIMIT} / ${UKRAINIAN_LIMIT}`);

      const button = screen.getByRole("button", { name: submit });

      await waitFor(() => {
        expect(button).toBeEnabled();
      });
      fireEvent.click(button);

      await waitFor(() => {
        expect(readSentRequests().map(({ body }) => body)).toEqual([
          expect.objectContaining({ message: "т".repeat(LIMIT) }),
        ]);
      });
    });

    it("keep the first 100 characters of the name and of the contact", async () => {
      renderOnSite(render(UKRAINIAN_SITE), UKRAINIAN_SITE);
      type(name, `${"н".repeat(100)}я`);
      type(contact, `${"1".repeat(100)}2`);

      await waitFor(() => {
        expect(fieldNamed(name)).toHaveValue("н".repeat(100));
        expect(fieldNamed(contact)).toHaveValue("1".repeat(100));
      });
    });

    it("are counted under the message from 1,800 characters on and not at 1,799", async () => {
      renderOnSite(render(UKRAINIAN_SITE), UKRAINIAN_SITE);
      type(message, "т".repeat(1800));

      await waitFor(() => {
        expect(counterUnder(message)).toBe(`1${NO_BREAK_SPACE}800 / ${UKRAINIAN_LIMIT}`);
      });

      type(message, "т".repeat(1799));

      await waitFor(() => {
        expect(counterUnder(message)).toBeNull();
      });

      type(message, "т".repeat(1950));

      await waitFor(() => {
        expect(counterUnder(message)).toBe(`1${NO_BREAK_SPACE}950 / ${UKRAINIAN_LIMIT}`);
      });
    });
  },
);

describe("the counter on an English page", () => {
  it.each([
    { ...CONTACT_FORM, label: CONTACT_FORM.message },
    { ...LEAD_FORM, label: ENGLISH_CHROME.leadForm.words.messageLabel.text },
  ])("groups the digits with a comma in the $form", async ({ render, label }) => {
    renderOnSite(render(ENGLISH_SITE), ENGLISH_SITE);
    type(label, "a".repeat(1950));

    await waitFor(() => {
      expect(counterUnder(label)).toBe("1,950 / 2,000");
    });
  });
});
