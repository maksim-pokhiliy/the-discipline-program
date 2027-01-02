import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type AdminLocaleListItem } from "@repo/contracts/cms/locale";
import { SECTION_SCHEMAS } from "@repo/contracts/cms/pages";

import { api } from "@app/lib/api";
import { resetMockNavigation, setMockNavigation } from "@app/test/mocks";
import { render } from "@app/test/render";

import { ENGLISH, makeLanguage, POLISH, UKRAINIAN } from "../../languages.fixtures";

import { LanguagesListView } from "./index";

vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());
vi.mock("next-auth/react", async () => (await import("@app/test/mocks")).buildNextAuthMock());

const ENABLED_POLISH = { ...POLISH, isEnabled: true };
const CATALOG = [ENGLISH, UKRAINIAN, ENABLED_POLISH];
const PREVIEW_UKRAINIAN = "Preview Українська on the site, opens in a new tab";
const PREVIEW_POLISH = "Preview Polski on the site, opens in a new tab";

const TEXTS = {
  "not-set-up":
    "The preview is not set up yet: the admin and the site need the same shared secret (docs/DEPLOY.md).",
  gone: "This language no longer exists, so there is nothing to preview.",
  failed: "The preview did not open. Try again in a minute.",
};

const openLanguages = async (
  search = "",
  locales: AdminLocaleListItem[] = CATALOG,
): Promise<void> => {
  setMockNavigation({ pathname: "/languages", search });
  vi.mocked(api.locales.list).mockResolvedValue(locales);
  render(<LanguagesListView />);
  await screen.findByRole("table");
};

const rowOf = (code: string): HTMLElement => {
  const row = screen.getByText(`/${code}`).closest("tr");

  if (row === null) {
    throw new Error(`no row of the table shows the path /${code}`);
  }

  return row;
};

const toggle = async (name: string, reloaded: AdminLocaleListItem[]): Promise<void> => {
  vi.mocked(api.locales.list).mockResolvedValue(reloaded);
  await act(async () => {
    fireEvent.click(screen.getByLabelText(`Enable ${name}`));
  });
};

const queryPreview = (name: string): HTMLElement | null => screen.queryByRole("link", { name });

beforeEach(() => {
  vi.spyOn(api.locales, "list");
  vi.spyOn(api.locales, "update").mockResolvedValue(undefined);
  vi.spyOn(toast, "success").mockImplementation(() => "toast");
});

afterEach(() => {
  resetMockNavigation();
  vi.restoreAllMocks();
});

describe("the link Preview in the table of languages", () => {
  it("opens the preview of a language that is off in a new tab, after Translate", async () => {
    await openLanguages();

    const row = within(rowOf(UKRAINIAN.code));
    const preview = row.getByRole("link", { name: PREVIEW_UKRAINIAN });
    const translate = row.getByRole("link", { name: `Translate ${UKRAINIAN.name}` });

    expect(preview).toHaveAttribute("href", "/api/admin/locales/uk/preview");
    expect(preview).toHaveAttribute("target", "_blank");
    expect(preview).toHaveAttribute("rel", "noopener noreferrer");
    expect(preview).toHaveTextContent(/^Preview$/);
    expect(within(preview).getByTestId("OpenInNewIcon")).toBeInTheDocument();
    expect(preview.innerHTML.indexOf("Preview")).toBeLessThan(
      preview.innerHTML.indexOf("OpenInNewIcon"),
    );
    expect(translate.compareDocumentPosition(preview)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("is there for a language that is off and wholly translated", async () => {
    await openLanguages("", [
      ENGLISH,
      makeLanguage({ translatedSectionCount: Object.keys(SECTION_SCHEMAS).length }),
    ]);

    expect(queryPreview(PREVIEW_UKRAINIAN)).toBeInTheDocument();
  });

  it("stands on the rows that are off and on no other", async () => {
    await openLanguages();

    expect(
      screen.getAllByRole("link", { name: /^Preview / }).map((link) => link.getAttribute("href")),
    ).toEqual(["/api/admin/locales/uk/preview"]);
    expect(
      within(rowOf(POLISH.code)).getByRole("link", { name: `Translate ${POLISH.name}` }),
    ).toHaveAttribute("href", "/pages?locale=pl");
  });

  it("comes when the language is switched off", async () => {
    await openLanguages();

    await toggle(POLISH.name, [ENGLISH, UKRAINIAN, POLISH]);

    expect(await screen.findByRole("link", { name: PREVIEW_POLISH })).toHaveAttribute(
      "href",
      "/api/admin/locales/pl/preview",
    );
  });

  it("goes when the language is switched on", async () => {
    await openLanguages();

    expect(queryPreview(PREVIEW_UKRAINIAN)).toBeInTheDocument();

    await toggle(UKRAINIAN.name, [ENGLISH, { ...UKRAINIAN, isEnabled: true }, ENABLED_POLISH]);
    await waitFor(() => expect(queryPreview(PREVIEW_UKRAINIAN)).toBeNull());

    expect(screen.getByLabelText(`Enable ${UKRAINIAN.name}`)).toBeChecked();
  });
});

describe("the notice of a preview that did not open", () => {
  it.each(["not-set-up", "gone", "failed"] as const)(
    "says once why, above the table: %s",
    async (problem) => {
      await openLanguages(`preview=${problem}`);

      const notice = screen.getByRole("alert");

      expect(notice).toHaveTextContent(TEXTS[problem]);
      expect(screen.getAllByText(TEXTS[problem])).toHaveLength(1);
      expect(notice.compareDocumentPosition(screen.getByRole("table"))).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
      expect(screen.getByLabelText(`Enable ${UKRAINIAN.name}`)).toBeEnabled();
    },
  );

  it.each([
    { problem: "not-set-up", severity: "Warning" },
    { problem: "gone", severity: "Warning" },
    { problem: "failed", severity: "Error" },
  ])("looks like $severity for $problem", async ({ problem, severity }) => {
    await openLanguages(`preview=${problem}`);

    expect(screen.getByRole("alert").className).toMatch(new RegExp(`MuiAlert-\\w*${severity}`));
  });

  it.each(["", "preview=", "preview=nope", "preview=FAILED", "other=failed"])(
    "is not there for the query %j",
    async (search) => {
      await openLanguages(search);

      expect(screen.queryByRole("alert")).toBeNull();
    },
  );
});
