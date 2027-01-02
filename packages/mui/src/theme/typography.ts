import { type CSSProperties } from "react";

import { type Theme, type ThemeOptions } from "@mui/material";

import { FONT_STACK_BASE, FONT_STACK_DISPLAY } from "../fonts/font-stacks";

declare module "@mui/material/styles" {
  interface TypographyVariants {
    hero: CSSProperties;
  }

  interface TypographyVariantsOptions {
    hero?: CSSProperties;
  }
}

declare module "@mui/material/Typography" {
  interface TypographyPropsVariantOverrides {
    hero: true;
  }
}

const HERO_LINE_HEIGHT = 1.1;
const HEADING_LINE_HEIGHT = 1.15;
const SMALL_HEADING_LINE_HEIGHT = 1.2;

export const typography = (baseTheme: Theme): NonNullable<ThemeOptions["typography"]> => {
  const pxToRem = baseTheme.typography.pxToRem;

  return {
    fontFamily: FONT_STACK_BASE,

    hero: {
      fontFamily: FONT_STACK_DISPLAY,
      fontWeight: 800,
      fontSize: "clamp(40px, 5.5vw, 68px)",
      lineHeight: HERO_LINE_HEIGHT,
      letterSpacing: "-0.02em",
      textTransform: "uppercase" as const,
    },

    h1: {
      fontFamily: FONT_STACK_DISPLAY,
      fontWeight: 700,
      fontSize: pxToRem(36),
      lineHeight: HEADING_LINE_HEIGHT,
      letterSpacing: "-0.01em",
      textTransform: "uppercase" as const,
    },

    h2: {
      fontFamily: FONT_STACK_DISPLAY,
      fontWeight: 700,
      fontSize: pxToRem(28),
      lineHeight: HEADING_LINE_HEIGHT,
      letterSpacing: "-0.005em",
      textTransform: "uppercase" as const,
    },

    h3: {
      fontFamily: FONT_STACK_DISPLAY,
      fontWeight: 700,
      fontSize: pxToRem(22),
      lineHeight: HEADING_LINE_HEIGHT,
      letterSpacing: "-0.005em",
      textTransform: "uppercase" as const,
    },

    h4: {
      fontFamily: FONT_STACK_DISPLAY,
      fontWeight: 700,
      fontSize: pxToRem(18),
      lineHeight: SMALL_HEADING_LINE_HEIGHT,
      letterSpacing: "-0.005em",
      textTransform: "uppercase" as const,
    },

    h5: {
      fontFamily: FONT_STACK_DISPLAY,
      fontWeight: 700,
      fontSize: pxToRem(16),
      lineHeight: SMALL_HEADING_LINE_HEIGHT,
      letterSpacing: "-0.005em",
      textTransform: "uppercase" as const,
    },

    h6: {
      fontFamily: FONT_STACK_DISPLAY,
      fontWeight: 700,
      fontSize: pxToRem(14),
      lineHeight: SMALL_HEADING_LINE_HEIGHT,
      letterSpacing: "-0.005em",
      textTransform: "uppercase" as const,
    },

    body1: {
      fontFamily: FONT_STACK_BASE,
      fontWeight: 400,
      fontSize: pxToRem(14),
      lineHeight: 1.5,
    },

    body2: {
      fontFamily: FONT_STACK_BASE,
      fontWeight: 400,
      fontSize: pxToRem(13),
      lineHeight: 1.5,
    },

    subtitle1: {
      fontFamily: FONT_STACK_BASE,
      fontWeight: 500,
      fontSize: pxToRem(12.5),
      lineHeight: 1.4,
    },

    subtitle2: {
      fontFamily: FONT_STACK_BASE,
      fontWeight: 500,
      fontSize: pxToRem(12),
      lineHeight: 1.4,
    },

    caption: {
      fontFamily: FONT_STACK_BASE,
      fontWeight: 400,
      fontSize: pxToRem(11),
      lineHeight: 1.4,
      color: baseTheme.palette.text.secondary,
    },

    overline: {
      fontFamily: FONT_STACK_BASE,
      fontWeight: 700,
      fontSize: pxToRem(10),
      lineHeight: 1,
      letterSpacing: "0.1em",
      textTransform: "uppercase" as const,
    },

    button: {
      fontFamily: FONT_STACK_BASE,
      fontWeight: 500,
      fontSize: pxToRem(13),
      lineHeight: 1.75,
      letterSpacing: "0.028em",
      textTransform: "uppercase" as const,
    },
  };
};
