import { Typography } from "@mui/material";
import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { render } from "../test/render";

const DISPLAY_VARIANTS = ["hero", "h1", "h2", "h3", "h4", "h5", "h6"] as const;
const DISPLAY_LINE_HEIGHT_FLOOR = 1.1;
const UNITLESS_NUMBER = /^\d+(?:\.\d+)?$/;
const SAMPLE_TEXT = "Display sample";

describe("theme display variants", () => {
  it.each(DISPLAY_VARIANTS)(
    `renders %s at a unitless line height of at least ${DISPLAY_LINE_HEIGHT_FLOOR}`,
    (variant) => {
      render(<Typography variant={variant}>{SAMPLE_TEXT}</Typography>);

      const { lineHeight } = window.getComputedStyle(screen.getByText(SAMPLE_TEXT));

      expect(lineHeight).toMatch(UNITLESS_NUMBER);
      expect(Number(lineHeight)).toBeGreaterThanOrEqual(DISPLAY_LINE_HEIGHT_FLOOR);
    },
  );
});
