import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { StorefrontProgramsPageContent } from "@app/modules/storefront";
import {
  acceptRequest,
  answerRequestsWith,
  fieldNamed,
  leave,
  lineUnder,
  readSentRequests,
  type,
} from "@app/test/forms";
import { setMockAddress } from "@app/test/mocks";
import {
  buildProduct,
  buildStorefrontPage,
  ENGLISH_PRODUCT,
  GRID_WORDS,
} from "@app/test/page-data.fixtures";
import { renderOnSite } from "@app/test/render";
import { UKRAINIAN_CHROME, UKRAINIAN_SITE } from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const { words } = UKRAINIAN_CHROME.leadForm;
const STRENGTH = buildProduct();
const ENDURANCE = ENGLISH_PRODUCT;
const PROGRAMS = [STRENGTH, ENDURANCE];

type Program = typeof STRENGTH;

const openLead = async ({ slug, title }: Program): Promise<void> => {
  const index = PROGRAMS.findIndex((program) => program.slug === slug);

  screen
    .getAllByRole("button", { name: GRID_WORDS.cardActionLabel })
    .slice(index, index + 1)
    .forEach((action) => fireEvent.click(action));
  fireEvent.click(await screen.findByRole("button", { name: GRID_WORDS.modalActionLabel }));

  await waitFor(() => {
    expect(screen.getByRole("dialog")).toHaveTextContent(words.title.text);
    expect(screen.queryByText(GRID_WORDS.modalActionLabel)).not.toBeInTheDocument();
  });
  expect(document.body).toHaveTextContent(title);
};

const closeLead = async (): Promise<void> => {
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: GRID_WORDS.modalDismissLabel }),
  );

  await waitFor(() => {
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
};

const send = async (contact: string): Promise<void> => {
  type(words.contactLabel.text, contact);

  const button = screen.getByRole("button", { name: words.submitLabel.text });

  await waitFor(() => {
    expect(button).toBeEnabled();
  });
  fireEvent.click(button);
};

const sentPrograms = (): unknown[] => readSentRequests().map(({ body }) => body);

const expectFreshForm = ({ title }: Program): void => {
  expect(screen.getByRole("dialog")).toHaveTextContent(`${words.productPrefix.text} ${title}`);
  expect(screen.queryByText(words.successTitle.text)).not.toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  expect(lineUnder(words.contactLabel.text)).toBe("");
  [words.nameLabel, words.contactLabel, words.messageLabel].forEach(({ text }) => {
    expect(fieldNamed(text)).toHaveValue("");
  });
};

beforeEach(() => {
  vi.restoreAllMocks();
  answerRequestsWith(acceptRequest);
  setMockAddress("/uk/storefront");
  renderOnSite(
    <StorefrontProgramsPageContent
      data={{ ...buildStorefrontPage("uk"), productsList: PROGRAMS }}
      locale="uk"
    />,
    UKRAINIAN_SITE,
  );
});

describe("a lead sent from the grid", () => {
  it.each(PROGRAMS)("carries the program $slug", async (program) => {
    await openLead(program);
    await send("+380");

    await waitFor(() => {
      expect(sentPrograms()).toEqual([
        { name: "", contact: "+380", program: program.slug, message: "" },
      ]);
    });
  });

  it("gives the form back, empty and for the same program, by the button after it", async () => {
    await openLead(ENDURANCE);
    await send("+380");
    fireEvent.click(await screen.findByRole("button", { name: words.sendAnotherLabel.text }));

    await waitFor(() => {
      expectFreshForm(ENDURANCE);
    });

    await send("+381");

    await waitFor(() => {
      expect(sentPrograms()).toEqual([
        expect.objectContaining({ contact: "+380", program: ENDURANCE.slug }),
        expect.objectContaining({ contact: "+381", program: ENDURANCE.slug }),
      ]);
    });
  });
});

describe("the lead dialog of another program", () => {
  it("opens on an empty form after a lead was sent", async () => {
    await openLead(STRENGTH);
    await send("+380");
    await screen.findByRole("heading", { name: words.successTitle.text });
    await closeLead();
    await openLead(ENDURANCE);

    expectFreshForm(ENDURANCE);
  });

  it("opens without the text, the line and the failure of the one before", async () => {
    answerRequestsWith(() => Promise.reject(new Error("Synthetic failure")));
    await openLead(STRENGTH);
    type(words.nameLabel.text, "Олена");
    await send("+380");
    await screen.findByRole("alert");
    type(words.contactLabel.text, "");
    leave(words.contactLabel.text);
    await waitFor(() => {
      expect(lineUnder(words.contactLabel.text)).toBe(words.contactRequiredMessage.text);
    });
    await closeLead();
    await openLead(ENDURANCE);

    expectFreshForm(ENDURANCE);
  });

  it("sends its own program though the one before answers meanwhile", async () => {
    const answers: ((response: Response) => void)[] = [];

    answerRequestsWith(() => new Promise((resolve) => answers.push(resolve)));
    await openLead(STRENGTH);
    await send("+380");
    await waitFor(() => {
      expect(answers).toHaveLength(1);
    });
    await closeLead();
    await openLead(ENDURANCE);
    type(words.nameLabel.text, "Олена");
    answers.forEach((answer) => answer(Response.json({ success: true, message: "" })));
    await send("+381");

    await waitFor(() => {
      expect(sentPrograms()).toEqual([
        expect.objectContaining({ contact: "+380", program: STRENGTH.slug }),
        expect.objectContaining({ name: "Олена", contact: "+381", program: ENDURANCE.slug }),
      ]);
    });
  });
});

describe("the lead dialog of the same program", () => {
  it("keeps what was typed when it is opened again", async () => {
    await openLead(STRENGTH);
    type(words.nameLabel.text, "Олена");
    await closeLead();
    await openLead(STRENGTH);

    expect(fieldNamed(words.nameLabel.text)).toHaveValue("Олена");
  });
});
