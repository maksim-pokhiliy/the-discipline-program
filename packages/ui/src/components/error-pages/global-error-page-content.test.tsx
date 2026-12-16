import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { FONT_FAMILY_BASE } from "@repo/mui/font-stacks";

import { fontFamilyList } from "../../test/font-family-list";

import { GlobalErrorPageContent } from "./global-error-page-content";

const CSS_VARIABLE_CALL = "var(";
const FONT_FAMILY_PROPERTY = "font-family";
const INHERITED_VALUE = "inherit";

const noop = (): void => undefined;

describe("GlobalErrorPageContent", () => {
  it("sets its body in the base family with no CSS variable in the stack", () => {
    render(<GlobalErrorPageContent reset={noop} />, { container: document });

    const { fontFamily } = window.getComputedStyle(document.body);

    expect(fontFamily).not.toContain(CSS_VARIABLE_CALL);
    expect(fontFamilyList(fontFamily)[0]).toBe(FONT_FAMILY_BASE);
  });

  it("makes the retry button inherit the body's family instead of the browser's button font", () => {
    render(<GlobalErrorPageContent reset={noop} />, { container: document });

    expect(screen.getByRole("button").style.getPropertyValue(FONT_FAMILY_PROPERTY)).toBe(
      INHERITED_VALUE,
    );
  });
});
