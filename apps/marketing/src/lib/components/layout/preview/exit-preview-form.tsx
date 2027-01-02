"use client";

import { type ReactNode } from "react";

import { Box, ButtonBase, buttonBaseClasses, type SxProps, type Theme } from "@mui/material";
import { usePathname, useSearchParams } from "next/navigation";

import { DEFAULT_LOCALE_CODE, type LocaleCode } from "@repo/contracts/cms/locale";

import { languageHref } from "@app/lib/site";

import {
  EXIT_FONT_SIZE_PX,
  EXIT_HEIGHT_SPACING,
  EXIT_OUTLINE_PX,
  EXIT_WORD,
  EXIT_WORD_ON_WIDE_SCREENS,
} from "./preview.constants";

const exitSx: SxProps<Theme> = (theme) => ({
  height: {
    xs: theme.spacing(EXIT_HEIGHT_SPACING.xs),
    sm: theme.spacing(EXIT_HEIGHT_SPACING.sm),
  },
  px: 1.25,
  borderRadius: 1,
  typography: "button",
  fontSize: theme.typography.pxToRem(EXIT_FONT_SIZE_PX),
  whiteSpace: "nowrap",
  bgcolor: "warning.contrastText",
  color: "warning.main",
  [`&.${buttonBaseClasses.root}:focus-visible`]: {
    bgcolor: "warning.contrastText",
    boxShadow: "none",
    outline: `${EXIT_OUTLINE_PX}px solid ${theme.palette.warning.contrastText}`,
    outlineOffset: EXIT_OUTLINE_PX,
  },
  [`&.${buttonBaseClasses.root}:hover, &.${buttonBaseClasses.root}:active`]: {
    bgcolor: "background.sunken",
  },
});

export type ExitPreviewFormProps = { locale: LocaleCode };

export const ExitPreviewForm = ({ locale }: ExitPreviewFormProps): ReactNode => {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const to = languageHref({ pathname, search, from: locale, to: DEFAULT_LOCALE_CODE });

  return (
    <Box
      component="form"
      method="post"
      action={`/api/preview/exit?${new URLSearchParams({ to })}`}
      sx={{ flexShrink: 0, ml: "auto" }}
    >
      <ButtonBase type="submit" sx={exitSx}>
        <span>
          {EXIT_WORD}{" "}
          <Box component="span" sx={{ display: { xs: "none", sm: "inline" } }}>
            {EXIT_WORD_ON_WIDE_SCREENS}
          </Box>
        </span>
      </ButtonBase>
    </Box>
  );
};
