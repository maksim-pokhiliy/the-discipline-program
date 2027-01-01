"use client";

import { type ReactNode } from "react";

import { CircularProgress, Stack } from "@mui/material";

import { useSite } from "@app/lib/site";

export const PageLoading = (): ReactNode => {
  const { chrome, langAttribute } = useSite();
  const { text, locale } = chrome.navigation.words.loadingLabel;

  return (
    <Stack pt={12}>
      <Stack
        role="status"
        aria-label={text}
        lang={langAttribute(locale)}
        direction="row"
        justifyContent="center"
        alignItems="center"
        minHeight="20vh"
      >
        <CircularProgress size={20} aria-hidden />
      </Stack>
    </Stack>
  );
};
