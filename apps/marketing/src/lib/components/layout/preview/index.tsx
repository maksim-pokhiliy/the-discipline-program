"use client";

import { type ReactNode } from "react";

import { appBarClasses, Box, dialogClasses, drawerClasses, GlobalStyles } from "@mui/material";

import { type LocaleCode } from "@repo/contracts/cms/locale";

import { PreviewStrip } from "./preview-strip";
import { STRIP_HEIGHT_VARIABLE } from "./preview.constants";

const STRIP_HEIGHT = `var(${STRIP_HEIGHT_VARIABLE})`;

const UNDER_THE_STRIP_SX = {
  [`& .${appBarClasses.root}, & a[href="#main-content"]`]: { top: "auto" },
};

const WINDOW_UNDER_THE_STRIP = (
  <GlobalStyles
    styles={{
      html: { scrollPaddingTop: STRIP_HEIGHT },
      [`body .${drawerClasses.paper}`]: {
        top: STRIP_HEIGHT,
        height: `calc(100% - ${STRIP_HEIGHT})`,
      },
      [`body .${dialogClasses.root}`]: { top: STRIP_HEIGHT },
    }}
  />
);

export type PreviewFrameProps = {
  language: string;
  locale: LocaleCode;
  children: ReactNode;
};

export const PreviewFrame = ({ language, locale, children }: PreviewFrameProps): ReactNode => (
  <Box sx={UNDER_THE_STRIP_SX}>
    {WINDOW_UNDER_THE_STRIP}

    <PreviewStrip language={language} locale={locale} />

    {children}
  </Box>
);
