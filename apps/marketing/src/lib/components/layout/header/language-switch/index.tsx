"use client";

import { useEffect, useId, useRef } from "react";

import { Box, ClickAwayListener, useMediaQuery } from "@mui/material";

import { useSite } from "@app/lib/site";

import { LANGUAGE_NAME_MIN_VIEWPORT_PX } from "../header.constants";

import { LanguageButton } from "./language-button";
import { LanguageIconButton } from "./language-icon-button";
import { LanguageList } from "./language-list";

const MIN_LANGUAGES = 2;

type LanguageSwitchProps = {
  compact: boolean;
  open: boolean;
  onToggle: () => void;
  onClose: () => void;
};

export const LanguageSwitch = ({ compact, open, onToggle, onClose }: LanguageSwitchProps) => {
  const { locale, languages, chrome } = useSite();
  const isNameShown = useMediaQuery((theme) => theme.breakpoints.up(LANGUAGE_NAME_MIN_VIEWPORT_PX));
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }

    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
        buttonRef.current?.focus();
      }
    };

    document.addEventListener("keydown", closeOnEscape);

    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [open, onClose]);

  if (languages.length < MIN_LANGUAGES) {
    return null;
  }

  const switchLabel = chrome.navigation.words.languageSwitchLabel.text;
  const currentName = languages.find(({ code }) => code === locale)?.name;
  const label = isNameShown && currentName ? `${switchLabel}: ${currentName}` : switchLabel;
  const SwitchButton = compact ? LanguageIconButton : LanguageButton;

  return (
    <ClickAwayListener onClickAway={onClose}>
      <Box sx={{ position: "relative" }}>
        <SwitchButton
          ref={buttonRef}
          label={label}
          listId={listId}
          open={open}
          onToggle={onToggle}
        />
        <LanguageList id={listId} open={open} onChoose={onClose} />
      </Box>
    </ClickAwayListener>
  );
};
