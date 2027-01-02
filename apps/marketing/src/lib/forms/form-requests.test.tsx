import { type ReactElement } from "react";

import { createEvent, fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  CONTACT_CONSTANTS,
  createContactSubmissionSchema,
  createLeadSubmissionSchema,
} from "@repo/contracts/cms/contact";

import { LeadFormModal } from "@app/lib/components/ui";
import { ContactFormSection } from "@app/modules/contact/sections";
import { acceptRequest, answerRequestsWith, readSentRequests, type } from "@app/test/forms";
import { buildProduct, CONTACT_FORM_WORDS } from "@app/test/page-data.fixtures";
import { settle } from "@app/test/queries";
import { renderOnSite } from "@app/test/render";
import { inEnglish, UKRAINIAN_CHROME, UKRAINIAN_SITE } from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const { words } = UKRAINIAN_CHROME.leadForm;
const ignore = (): void => undefined;

type FormCase = {
  form: string;
  ui: ReactElement;
  name: string;
  contact: string;
  message: string;
  submit: string;
  isAccepted: (body: unknown) => boolean;
};

const FORMS: FormCase[] = [
  {
    form: "contact form",
    ui: <ContactFormSection form={CONTACT_FORM_WORDS} programOptions={[]} servedLocale="uk" />,
    name: CONTACT_FORM_WORDS.fieldLabels.name,
    contact: CONTACT_FORM_WORDS.fieldLabels.contact,
    message: CONTACT_FORM_WORDS.fieldLabels.message,
    submit: CONTACT_FORM_WORDS.submitLabel,
    isAccepted: (body) => createContactSubmissionSchema.safeParse(body).success,
  },
  {
    form: "lead form",
    ui: (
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
    isAccepted: (body) => createLeadSubmissionSchema.safeParse(body).success,
  },
];

const readyButton = async (label: string): Promise<HTMLElement> => {
  const button = await screen.findByRole("button", { name: label });

  await waitFor(() => {
    expect(button).toBeEnabled();
  });

  return button;
};

const submitTwiceAtOnce = (button: HTMLElement): void => {
  const form = button.closest("form") ?? button;

  form.dispatchEvent(createEvent.submit(form));
  form.dispatchEvent(createEvent.submit(form));
};

beforeEach(() => {
  vi.restoreAllMocks();
  answerRequestsWith(acceptRequest);
});

describe.each(FORMS)("the requests of the $form", (formCase) => {
  const { ui, name, contact, message, submit, isAccepted } = formCase;

  const fill = (): void => {
    type(name, "Олена");
    type(contact, "+380");
    type(message, "Добрий день");
  };

  it("are one for two submits before the button is drawn disabled", async () => {
    answerRequestsWith(() => new Promise(() => undefined));
    renderOnSite(ui, UKRAINIAN_SITE);
    fill();
    submitTwiceAtOnce(await readyButton(submit));
    await waitFor(() => {
      expect(readSentRequests()).not.toEqual([]);
    });
    await settle();

    expect(readSentRequests()).toHaveLength(1);
  });

  it("go out again at the next press after a failure", async () => {
    answerRequestsWith(() => Promise.reject(new Error("Synthetic failure")));
    renderOnSite(ui, UKRAINIAN_SITE);
    fill();
    fireEvent.click(await readyButton(submit));
    await screen.findByRole("alert");
    fireEvent.click(await readyButton(submit));

    await waitFor(() => {
      expect(readSentRequests()).toHaveLength(2);
    });
  });

  it.each(["…", "№", "™"])("carry a full field of %s as typed, and are accepted", async (sign) => {
    const typed = {
      name: sign.repeat(CONTACT_CONSTANTS.MAX_NAME_LENGTH),
      contact: sign.repeat(CONTACT_CONSTANTS.MAX_CONTACT_LENGTH),
      message: sign.repeat(CONTACT_CONSTANTS.MAX_MESSAGE_LENGTH),
    };

    renderOnSite(ui, UKRAINIAN_SITE);
    type(name, typed.name);
    type(contact, typed.contact);
    type(message, typed.message);
    fireEvent.click(await readyButton(submit));
    await waitFor(() => {
      expect(readSentRequests()).toHaveLength(1);
    });

    const bodies = readSentRequests().map(({ body }) => body);

    expect(bodies).toEqual([expect.objectContaining(typed)]);
    expect(bodies.every(isAccepted)).toBe(true);
  });

  it("carry a contact in angle brackets as typed", async () => {
    renderOnSite(ui, UKRAINIAN_SITE);
    fill();
    type(contact, "<olena@example.com>");
    fireEvent.click(await readyButton(submit));

    await waitFor(() => {
      expect(readSentRequests().map(({ body }) => body)).toEqual([
        expect.objectContaining({ contact: "<olena@example.com>" }),
      ]);
    });
  });
});
