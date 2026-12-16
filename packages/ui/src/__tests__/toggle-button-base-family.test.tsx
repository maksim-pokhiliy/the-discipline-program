import { ToggleButton } from "@mui/material";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { theme } from "@repo/mui";

import { fontFamilyList } from "../test/font-family-list";
import { render } from "../test/render";

const SEGMENT = "Week";

describe("theme ToggleButton override", () => {
  it("renders a segment in the theme's base family", () => {
    render(<ToggleButton value={SEGMENT}>{SEGMENT}</ToggleButton>);

    const segment = screen.getByRole("button", { name: SEGMENT });

    expect(fontFamilyList(window.getComputedStyle(segment).fontFamily)).toEqual(
      fontFamilyList(theme.typography.fontFamily),
    );
  });
});
