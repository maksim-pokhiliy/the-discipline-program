import { screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { MarketingHeader } from "@app/lib/components/layout";
import { setViewportWidth } from "@app/test/browser";
import { renderOnSite } from "@app/test/render";
import { ENGLISH_CHROME } from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const classSelectorsOf = (element: Element): string[] =>
  [...element.classList].map((name) => `.${name}`);

const displaysIn = (rules: CSSRuleList, element: Element): string[] =>
  [...rules].flatMap((rule) => {
    if (rule instanceof CSSMediaRule) {
      return window.matchMedia(rule.media.mediaText).matches
        ? displaysIn(rule.cssRules, element)
        : [];
    }

    return rule instanceof CSSStyleRule && classSelectorsOf(element).includes(rule.selectorText)
      ? [rule.style.display].filter(Boolean)
      : [];
  });

const displayAt = (widthPx: number, element: Element): string | undefined => {
  setViewportWidth(widthPx);

  return [...document.styleSheets].flatMap((sheet) => displaysIn(sheet.cssRules, element)).at(-1);
};

it("the menu in the server's markup is drawn from 900 px up only", () => {
  setViewportWidth();
  renderOnSite(<MarketingHeader />);

  const menu = screen.getByRole("navigation", {
    name: ENGLISH_CHROME.navigation.words.navigationLabel.text,
  });
  const surface = menu.parentElement ?? menu;

  expect([320, 899, 900, 1920].map((widthPx) => displayAt(widthPx, surface))).toEqual([
    "none",
    "none",
    "block",
    "block",
  ]);
});
