"use client";

import { type ReactNode } from "react";

import { Box, Stack, type SxProps, type Theme, Typography } from "@mui/material";

import { type LocaleCode } from "@repo/contracts/cms/locale";

import { ExitPreviewForm } from "./exit-preview-form";
import {
  MESSAGE_AFTER_LANGUAGE,
  STACKED_GAP_SPACING,
  STRIP_GAP_SPACING,
  STRIP_MIN_HEIGHT_SPACING,
  STRIP_NAME,
  TAG_WORD,
} from "./preview.constants";
import { useStripHeight } from "./use-strip-height";

const stripSx: SxProps<Theme> = (theme) => ({
  position: "sticky",
  top: 0,
  zIndex: theme.zIndex.tooltip + 1,
  display: "flex",
  alignItems: "center",
  gap: STRIP_GAP_SPACING,
  minHeight: theme.spacing(STRIP_MIN_HEIGHT_SPACING),
  px: 2,
  py: 0.75,
  bgcolor: "warning.main",
  color: "warning.contrastText",
});

const tagSx: SxProps<Theme> = {
  flexShrink: 0,
  px: 0.75,
  py: 0.5,
  border: 1,
  borderColor: "warning.contrastText",
  borderRadius: 0.5,
};

export type PreviewStripProps = {
  language: string;
  locale: LocaleCode;
};

export const PreviewStrip = ({ language, locale }: PreviewStripProps): ReactNode => {
  const stripRef = useStripHeight();

  return (
    <Box component="section" ref={stripRef} aria-label={STRIP_NAME} lang="en" sx={stripSx}>
      <Stack
        direction={{ xs: "column", sm: "row" }}
        sx={{
          alignItems: { xs: "flex-start", sm: "center" },
          gap: { xs: STACKED_GAP_SPACING, sm: STRIP_GAP_SPACING },
        }}
      >
        <Typography component="span" variant="overline" sx={tagSx}>
          {TAG_WORD}
        </Typography>

        <Typography variant="body2" sx={{ fontWeight: 500, overflowWrap: "anywhere" }}>
          {language} {MESSAGE_AFTER_LANGUAGE}
        </Typography>
      </Stack>

      <ExitPreviewForm locale={locale} />
    </Box>
  );
};
