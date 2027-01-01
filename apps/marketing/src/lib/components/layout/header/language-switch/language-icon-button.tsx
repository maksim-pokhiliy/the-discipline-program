"use client";

import LanguageIcon from "@mui/icons-material/Language";
import { IconButton } from "@mui/material";

import { type LanguageButtonProps } from "./language-button";

export const LanguageIconButton = ({ ref, label, listId, open, onToggle }: LanguageButtonProps) => (
  <IconButton
    ref={ref}
    size="medium"
    color="primary"
    aria-label={label}
    aria-expanded={open}
    aria-controls={listId}
    onClick={onToggle}
  >
    <LanguageIcon color="primary" />
  </IconButton>
);
