import { act, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { setViewportWidth } from "@app/test/browser";
import { buildNextNavigationMock, setMockAddress } from "@app/test/mocks";
import { renderOnSite } from "@app/test/render";
import { UKRAINIAN_SITE } from "@app/test/site.fixtures";

import { PreviewFrame } from "./index";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const renderPreviewAt = (address: string): void => {
  setMockAddress(address);
  renderOnSite(
    <PreviewFrame language="Ukrainian" locale="uk">
      <p>The site itself</p>
    </PreviewFrame>,
    UKRAINIAN_SITE,
  );
};

const walkTo = (address: string): void => {
  const router = buildNextNavigationMock().useRouter();

  act(() => router.push(address));
};

const readExit = (): HTMLElement =>
  within(screen.getByRole("region", { name: "Language preview" })).getByRole("button");

const leadsTo = (): string | null => {
  const address = readExit().closest("form")?.getAttribute("action") ?? "";

  return new URL(address, "https://site.test").searchParams.get("to");
};

const isMatching = (element: Element, selector: string): boolean => {
  try {
    return element.matches(selector);
  } catch {
    return false;
  }
};

const displaysIn = (rules: CSSRuleList, element: Element): string[] =>
  [...rules].flatMap((rule) => {
    if (rule instanceof CSSMediaRule) {
      return window.matchMedia(rule.media.mediaText).matches
        ? displaysIn(rule.cssRules, element)
        : [];
    }

    return rule instanceof CSSStyleRule && isMatching(element, rule.selectorText)
      ? [rule.style.display].filter(Boolean)
      : [];
  });

const isDrawn = (element: Element): boolean =>
  [...document.styleSheets].flatMap((sheet) => displaysIn(sheet.cssRules, element)).at(-1) !==
  "none";

const drawnText = (root: Element): string =>
  [...root.childNodes]
    .map((node) => {
      if (node instanceof Element) {
        return isDrawn(node) ? drawnText(node) : "";
      }

      return node.textContent ?? "";
    })
    .join("");

afterEach(() => {
  setViewportWidth();
});

describe("the strip of a preview in the browser", () => {
  it("leads out to the page the reader has walked to", () => {
    renderPreviewAt("/uk/about?x=1");

    expect(leadsTo()).toBe("/about?x=1");

    walkTo("/uk/faq");

    expect(leadsTo()).toBe("/faq");
    expect(screen.getByText("The site itself")).toBeInTheDocument();
  });

  it.each([
    { widthPx: 320, label: "Exit" },
    { widthPx: 599, label: "Exit" },
    { widthPx: 600, label: "Exit preview" },
    { widthPx: 1280, label: "Exit preview" },
  ])("names its button $label at $widthPx px", ({ widthPx, label }) => {
    setViewportWidth(widthPx);
    renderPreviewAt("/uk");

    expect(drawnText(readExit()).replace(/\s+/g, " ").trim()).toBe(label);
    expect(readExit()).not.toHaveAttribute("aria-label");
  });
});
