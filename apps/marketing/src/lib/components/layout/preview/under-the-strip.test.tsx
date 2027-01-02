import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { theme } from "@repo/mui";
import { BaseModal } from "@repo/ui";

import { setViewportWidth } from "@app/test/browser";
import { readStrip, renderPreviewedSite } from "@app/test/preview-frame";
import { ENGLISH_CHROME } from "@app/test/site.fixtures";
import { styleOf } from "@app/test/styles";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const PHONE_WIDTH_PX = 390;
const { openMenuLabel, closeMenuLabel, skipToContentLabel } = ENGLISH_CHROME.navigation.words;

const fixedSurfaceAround = (element: Element): Element => {
  const surface = [...document.querySelectorAll("*")]
    .filter((candidate) => candidate.contains(element))
    .filter((candidate) => styleOf(candidate, "position") === "fixed")
    .at(-1);

  if (surface === undefined) {
    throw new Error("the element stands on no surface that is fixed to the window");
  }

  return surface;
};

beforeEach(() => {
  setViewportWidth(PHONE_WIDTH_PX);
});

describe("the strip of a preview", () => {
  it("stays at the top of the window while the page scrolls", () => {
    renderPreviewedSite();

    expect(styleOf(readStrip(), "position")).toBe("sticky");
    expect(styleOf(readStrip(), "top")).toBe("0px");
  });

  it("lies above everything the site can open", () => {
    renderPreviewedSite();

    expect(Number(styleOf(readStrip(), "z-index"))).toBeGreaterThan(theme.zIndex.tooltip);
  });
});

describe("what the site fixes to the window during a preview", () => {
  it("has the header right under the strip", () => {
    renderPreviewedSite();

    const header = screen.getByRole("banner");

    expect(styleOf(header, "position")).toBe("fixed");
    expect(styleOf(header, "top")).toBe("auto");
  });

  it("has the skip link right under the strip when the keyboard reaches it", () => {
    renderPreviewedSite();

    const link = screen.getByText(skipToContentLabel.text);

    fireEvent.keyDown(document.body, { key: "Tab" });
    act(() => link.focus());

    expect(styleOf(link, "position")).toBe("fixed");
    expect(styleOf(link, "top")).toBe("auto");
  });

  it("has the open menu, with the button that closes it, between the strip and the bottom", () => {
    renderPreviewedSite();
    fireEvent.click(screen.getByRole("button", { name: openMenuLabel.text }));

    const menu = fixedSurfaceAround(screen.getByRole("button", { name: closeMenuLabel.text }));

    expect(styleOf(menu, "top")).toMatch(/^var\(--preview-strip-height\b/);
    expect(styleOf(menu, "height")).toMatch(/100% - var\(--preview-strip-height\b/);
  });

  it("has an open dialog, with the button that closes it, under the strip", () => {
    renderPreviewedSite({
      children: (
        <BaseModal open onClose={() => undefined} title="A program">
          What the program is
        </BaseModal>
      ),
    });

    const dialog = fixedSurfaceAround(screen.getByRole("button", { name: "Close" }));

    expect(styleOf(dialog, "top")).toMatch(/^var\(--preview-strip-height\b/);
  });
});
