import { fireEvent, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type ContactPageData } from "@repo/contracts/cms/pages";

import { ContactPageContent } from "@app/modules/contact";
import { ContactFormSection } from "@app/modules/contact/sections";
import {
  acceptRequest,
  answerRequestsWith,
  FAILURES,
  fieldNamed,
  leave,
  readSentRequests,
  type,
} from "@app/test/forms";
import { buildContactPage, CONTACT_FORM_WORDS } from "@app/test/page-data.fixtures";
import { languageOf } from "@app/test/queries";
import { renderOnSite } from "@app/test/render";
import { UKRAINIAN_CHROME, UKRAINIAN_SITE } from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const { fieldLabels } = CONTACT_FORM_WORDS;
const LATIN_WORD = /[A-Za-z]{2,}/;
const READ_ALOUD = ["aria-label", "placeholder", "title", "alt"];

const renderForm = (form: NonNullable<ContactPageData["form"]>): void => {
  renderOnSite(
    <ContactFormSection form={form} programOptions={[]} servedLocale="uk" />,
    UKRAINIAN_SITE,
  );
};

const submit = async (label: string = CONTACT_FORM_WORDS.submitLabel): Promise<void> => {
  const button = screen.getByRole("button", { name: label });

  await waitFor(() => {
    expect(button).toBeEnabled();
  });
  fireEvent.click(button);
};

const fillAndSubmit = async (): Promise<void> => {
  type(fieldLabels.name, "Олена");
  type(fieldLabels.contact, "+380");
  type(fieldLabels.message, "Добрий день");
  await submit();
};

const everythingToRead = (): string[] => [
  document.body.textContent ?? "",
  ...READ_ALOUD.flatMap((name) =>
    [...document.body.querySelectorAll(`[${name}]`)].map(
      (element) => element.getAttribute(name) ?? "",
    ),
  ),
];

const expectNoEnglish = (): void => {
  expect(everythingToRead().filter((text) => LATIN_WORD.test(text))).toEqual([]);
};

beforeEach(() => {
  vi.restoreAllMocks();
});

describe("sending the contact form", () => {
  it.each(FAILURES)("answers $failure with the section's own message", async ({ answer }) => {
    answerRequestsWith(answer);
    renderForm(CONTACT_FORM_WORDS);
    await fillAndSubmit();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      new RegExp(`^${CONTACT_FORM_WORDS.errorMessage}$`),
    );
  });

  it("answers a failure with the lead form's message when the section has none", async () => {
    answerRequestsWith(() => Promise.reject(new Error("Synthetic failure")));
    renderForm({ ...CONTACT_FORM_WORDS, errorMessage: undefined });
    await fillAndSubmit();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      new RegExp(`^${UKRAINIAN_CHROME.leadForm.words.errorMessage.text}$`),
    );
  });

  it("holds the button while the request runs, then thanks and starts again", async () => {
    const answers: ((response: Response) => void)[] = [];

    answerRequestsWith(() => new Promise((resolve) => answers.push(resolve)));
    renderForm(CONTACT_FORM_WORDS);
    await fillAndSubmit();

    expect(
      await screen.findByRole("button", { name: CONTACT_FORM_WORDS.sendingLabel }),
    ).toBeDisabled();
    expect(readSentRequests()).toEqual([
      {
        path: "/api/public/contact",
        body: { name: "Олена", contact: "+380", program: "", message: "Добрий день" },
      },
    ]);

    answers.forEach((answer) => answer(Response.json({ success: true, message: "Server text" })));

    expect(
      await screen.findByRole("heading", { name: CONTACT_FORM_WORDS.successTitle }),
    ).toBeInTheDocument();
    expect(screen.getByText(CONTACT_FORM_WORDS.successMessage)).toBeInTheDocument();
    expect(screen.queryByText("Server text")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: CONTACT_FORM_WORDS.sendAnotherLabel }));

    await waitFor(() => {
      expect(fieldNamed(fieldLabels.name)).toHaveValue("");
    });
  });

  it("offers another message by the English fallback, marked, when the word is missing", async () => {
    answerRequestsWith(acceptRequest);
    renderForm({ ...CONTACT_FORM_WORDS, sendAnotherLabel: undefined });
    await fillAndSubmit();

    expect(languageOf(await screen.findByText("Send another"))).toBe("en");
  });
});

describe("the whole contact page in Ukrainian", () => {
  it("shows no English with its fields left empty nor with its request failed", async () => {
    answerRequestsWith(() => Promise.reject(new Error("Synthetic failure")));
    renderOnSite(<ContactPageContent data={buildContactPage("uk")} locale="uk" />, UKRAINIAN_SITE);
    leave(fieldLabels.name);
    leave(fieldLabels.contact);
    leave(fieldLabels.message);

    expect(await screen.findByText(CONTACT_FORM_WORDS.nameRequiredMessage)).toBeInTheDocument();
    expect(await screen.findByText(CONTACT_FORM_WORDS.messageRequiredMessage)).toBeInTheDocument();
    expectNoEnglish();

    await fillAndSubmit();

    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expectNoEnglish();
  });
});
