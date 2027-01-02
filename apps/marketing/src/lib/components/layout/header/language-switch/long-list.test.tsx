import { screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { theme } from "@repo/mui";

import { LANGUAGE_LIST_RESERVED_HEIGHT_SPACING } from "@app/lib/components/layout/header/header.constants";
import { LanguageList } from "@app/lib/components/layout/header/language-switch/language-list";
import { renderOnSite } from "@app/test/render";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

it("the list of languages leaves the room above it free and scrolls", () => {
  renderOnSite(<LanguageList id="languages" open onChoose={() => undefined} />);

  const { maxHeight, overflowY } = getComputedStyle(screen.getByRole("list"));

  expect(maxHeight).toBe(`calc(100dvh - ${theme.spacing(LANGUAGE_LIST_RESERVED_HEIGHT_SPACING)})`);
  expect(overflowY).toBe("auto");
});
