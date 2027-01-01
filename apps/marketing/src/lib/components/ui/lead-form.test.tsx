import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type ServedProduct } from "@repo/contracts/cms/product";

import { LeadFormModal } from "@app/lib/components/ui";
import { type SiteData } from "@app/lib/site";
import {
  acceptRequest,
  answerRequestsWith,
  FAILURES,
  leave,
  lineUnder,
  readSentRequests,
  type,
} from "@app/test/forms";
import { buildProduct, ENGLISH_PRODUCT, GRID_WORDS } from "@app/test/page-data.fixtures";
import { languageOf } from "@app/test/queries";
import { renderOnSite } from "@app/test/render";
import {
  inUkrainian,
  UKRAINIAN_CHROME,
  UKRAINIAN_SITE,
  UKRAINIAN_SITE_IN_ENGLISH_WORDS,
} from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const { words } = UKRAINIAN_CHROME.leadForm;
const ignore = (): void => undefined;

const renderLeadForm = (
  product: ServedProduct = buildProduct(),
  site: SiteData = UKRAINIAN_SITE,
): HTMLElement => {
  renderOnSite(
    <LeadFormModal
      product={product}
      dismissLabel={inUkrainian(GRID_WORDS.modalDismissLabel)}
      open
      onClose={ignore}
    />,
    site,
  );

  return screen.getByRole("dialog");
};

const submitButton = (): HTMLElement =>
  screen.getByRole("button", { name: words.submitLabel.text });

const fillAndSubmit = async (): Promise<void> => {
  type(words.contactLabel.text, "1");

  await waitFor(() => {
    expect(submitButton()).toBeEnabled();
  });
  fireEvent.click(submitButton());
};

beforeEach(() => {
  vi.restoreAllMocks();
  answerRequestsWith(acceptRequest);
});

describe("the words of the lead form", () => {
  it("are the stored ones, with the program it is for and the grid's word on the X", () => {
    const dialog = renderLeadForm();

    expect(dialog).toHaveTextContent(words.title.text);
    expect(dialog).toHaveTextContent(`${words.productPrefix.text} Сила`);
    expect(
      within(dialog).getByRole("button", { name: GRID_WORDS.modalDismissLabel }),
    ).toBeInTheDocument();
    expect(submitButton()).toBeDisabled();
  });

  it("mark the title of an English program alone", () => {
    renderLeadForm(ENGLISH_PRODUCT);

    expect(languageOf(screen.getByText(ENGLISH_PRODUCT.title))).toBe("en");
    expect(languageOf(screen.getByRole("dialog"))).toBeNull();
  });

  it("mark the whole form when it is served in English on a Ukrainian page", () => {
    const dialog = renderLeadForm(buildProduct(), UKRAINIAN_SITE_IN_ENGLISH_WORDS);

    expect(languageOf(dialog)).toBe("en");
    expect(languageOf(screen.getByText("Сила"))).toBe("uk");
  });
});

describe("the fields of the lead form", () => {
  it("show a line under the contact once it is left empty, until a character is typed", async () => {
    renderLeadForm();

    expect(lineUnder(words.contactLabel.text)).toBe("");

    leave(words.contactLabel.text);

    await waitFor(() => {
      expect(lineUnder(words.contactLabel.text)).toBe(words.contactRequiredMessage.text);
    });

    type(words.contactLabel.text, "1");

    await waitFor(() => {
      expect(lineUnder(words.contactLabel.text)).toBe("");
      expect(submitButton()).toBeEnabled();
    });

    type(words.contactLabel.text, "");

    await waitFor(() => {
      expect(lineUnder(words.contactLabel.text)).toBe(words.contactRequiredMessage.text);
      expect(submitButton()).toBeDisabled();
    });
  });

  it("let the name and the message stay empty without a line", async () => {
    renderLeadForm();
    leave(words.nameLabel.text);
    leave(words.messageLabel.text);
    type(words.contactLabel.text, "1");

    await waitFor(() => {
      expect(submitButton()).toBeEnabled();
    });
    expect(lineUnder(words.nameLabel.text)).toBe("");
    expect(lineUnder(words.messageLabel.text)).toBe("");
  });
});

describe("sending the lead form", () => {
  it.each(FAILURES)("answers $failure with the stored message", async ({ answer }) => {
    answerRequestsWith(answer);
    renderLeadForm();
    await fillAndSubmit();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      new RegExp(`^${words.errorMessage.text}$`),
    );
  });

  it("holds the button while the request runs, then thanks and offers another", async () => {
    const answers: ((response: Response) => void)[] = [];

    answerRequestsWith(() => new Promise((resolve) => answers.push(resolve)));

    const dialog = renderLeadForm();

    await fillAndSubmit();

    expect(await screen.findByRole("button", { name: words.sendingLabel.text })).toBeDisabled();
    expect(readSentRequests()).toEqual([
      {
        path: "/api/public/lead",
        body: { name: "", contact: "1", program: "strength", message: "" },
      },
    ]);

    answers.forEach((answer) => answer(Response.json({ success: true, message: "Server text" })));

    expect(
      await screen.findByRole("heading", { name: words.successTitle.text }),
    ).toBeInTheDocument();
    expect(dialog).toHaveTextContent(words.successMessage.text);
    expect(dialog).not.toHaveTextContent("Server text");
    expect(screen.getByRole("button", { name: words.sendAnotherLabel.text })).toBeInTheDocument();
  });
});
