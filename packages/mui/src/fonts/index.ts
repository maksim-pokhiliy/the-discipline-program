import { Fira_Sans, Fira_Sans_Extra_Condensed } from "next/font/google";

export const fontBase = Fira_Sans({
  subsets: ["latin", "cyrillic"],
  weight: ["300", "400", "500", "600", "700"],
  display: "swap",
  variable: "--font-base",
});

export const fontDisplay = Fira_Sans_Extra_Condensed({
  subsets: ["latin", "cyrillic"],
  weight: ["600", "700", "800"],
  display: "swap",
  variable: "--font-display",
});

export const fontVariables = `${fontBase.variable} ${fontDisplay.variable}`;
