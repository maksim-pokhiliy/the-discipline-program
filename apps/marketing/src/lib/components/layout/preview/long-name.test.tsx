import { within } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { readStrip, renderPreviewedSite } from "@app/test/preview-frame";
import { inheritedStyleOf } from "@app/test/styles";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const LONG_NAME = "Donaudampfschifffahrtsgesellschaftskapitän";

it("a language name without spaces breaks inside the strip and leaves room for the exit", () => {
  renderPreviewedSite({ language: LONG_NAME });

  const message = within(readStrip()).getByText(
    `${LONG_NAME} is not public yet. Only you can see it.`,
  );

  expect(inheritedStyleOf(message, "overflow-wrap")).toBe("anywhere");
});
