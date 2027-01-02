"use client";

import { type Ref } from "react";

import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import LanguageIcon from "@mui/icons-material/Language";
import { Box, Button, type SxProps, type Theme } from "@mui/material";

import { useSite } from "@app/lib/site";

import {
  FLOATING_SURFACE_SX,
  LANGUAGE_BUTTON_HEIGHT_SPACING,
  LANGUAGE_BUTTON_WIDTH_SPACING,
  LANGUAGE_NAME_MAX_WIDTH_SPACING,
  LANGUAGE_NAME_MIN_VIEWPORT_PX,
} from "../header.constants";

const buttonSx: SxProps<Theme> = (theme) => ({
  gap: 1,
  minWidth: theme.spacing(LANGUAGE_BUTTON_WIDTH_SPACING),
  minHeight: theme.spacing(LANGUAGE_BUTTON_HEIGHT_SPACING),
  py: 2,
  pl: 1.75,
  pr: 1.25,
});

const nameSx: SxProps<Theme> = (theme) => ({
  display: "none",
  maxWidth: theme.spacing(LANGUAGE_NAME_MAX_WIDTH_SPACING),
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
  [theme.breakpoints.up(LANGUAGE_NAME_MIN_VIEWPORT_PX)]: { display: "block" },
});

const chevronSx: SxProps<Theme> = (theme) => ({
  transition: theme.transitions.create("transform", {
    duration: theme.transitions.duration.shortest,
  }),
});

export type LanguageButtonProps = {
  ref: Ref<HTMLButtonElement>;
  label: string;
  listId: string;
  open: boolean;
  onToggle: () => void;
};

export const LanguageButton = ({ ref, label, listId, open, onToggle }: LanguageButtonProps) => {
  const { locale, languages, chrome, langAttribute } = useSite();
  const current = languages.find(({ code }) => code === locale);

  return (
    <Box sx={FLOATING_SURFACE_SX}>
      <Button
        ref={ref}
        variant="text"
        color="secondary"
        size="medium"
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        onClick={onToggle}
        sx={buttonSx}
      >
        <LanguageIcon fontSize="small" />

        {current && (
          <Box
            component="span"
            lang={langAttribute(current.code, chrome.navigation.locale)}
            sx={nameSx}
          >
            {current.name}
          </Box>
        )}

        <ExpandMoreIcon
          fontSize="small"
          sx={[chevronSx, open && { transform: "rotate(180deg)" }]}
        />
      </Button>
    </Box>
  );
};
