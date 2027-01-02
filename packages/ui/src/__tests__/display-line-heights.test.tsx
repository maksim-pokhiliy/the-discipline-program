import { Typography } from "@mui/material";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { render } from "../test/render";

const LINE_HEIGHTS = [
  ["hero", "1.1"],
  ["h1", "1.15"],
  ["h2", "1.15"],
  ["h3", "1.15"],
  ["h4", "1.2"],
  ["h5", "1.2"],
  ["h6", "1.2"],
] as const;
const SAMPLE_TEXT = "Display sample";

describe("theme display variants", () => {
  it.each(LINE_HEIGHTS)("renders %s at a unitless line height of %s", (variant, expected) => {
    render(<Typography variant={variant}>{SAMPLE_TEXT}</Typography>);

    const { lineHeight } = window.getComputedStyle(screen.getByText(SAMPLE_TEXT));

    expect(lineHeight).toBe(expected);
  });
});
