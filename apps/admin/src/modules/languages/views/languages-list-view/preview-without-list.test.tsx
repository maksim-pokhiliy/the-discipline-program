import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type AdminLocaleListItem } from "@repo/contracts/cms/locale";

import { api } from "@app/lib/api";
import { resetMockNavigation, setMockNavigation } from "@app/test/mocks";
import { render } from "@app/test/render";

import { makePending } from "../../languages.fixtures";

import { LanguagesListView } from "./index";

vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());
vi.mock("next-auth/react", async () => (await import("@app/test/mocks")).buildNextAuthMock());

const FAILED = "The preview did not open. Try again in a minute.";

beforeEach(() => {
  setMockNavigation({ pathname: "/languages", search: "preview=failed" });
  vi.spyOn(api.locales, "list");
});

afterEach(() => {
  resetMockNavigation();
  vi.restoreAllMocks();
});

describe("the notice of a preview that did not open, without the list of languages", () => {
  it("is there while the list is still loading", () => {
    vi.mocked(api.locales.list).mockReturnValue(makePending<AdminLocaleListItem[]>().promise);
    render(<LanguagesListView />);

    expect(screen.getByText("Loading languages...")).toBeInTheDocument();
    expect(screen.getByText(FAILED)).toBeInTheDocument();
  });

  it("is there when the list has failed to load", async () => {
    vi.mocked(api.locales.list).mockRejectedValue(new Error("Synthetic failure of the database"));
    render(<LanguagesListView />);

    expect(await screen.findByText("Failed to load data")).toBeInTheDocument();
    expect(screen.getByText(FAILED)).toBeInTheDocument();
  });
});
