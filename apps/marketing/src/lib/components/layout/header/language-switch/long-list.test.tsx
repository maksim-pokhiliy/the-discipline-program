import { screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { LanguageList } from "@app/lib/components/layout/header/language-switch/language-list";
import { renderOnSite } from "@app/test/render";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

it("the list of languages ends within the viewport and scrolls", () => {
  renderOnSite(<LanguageList id="languages" open onChoose={() => undefined} />);

  const { maxHeight, overflowY } = getComputedStyle(screen.getByRole("list"));

  expect(maxHeight).toMatch(/^calc\(100dvh - /);
  expect(overflowY).toBe("auto");
});
