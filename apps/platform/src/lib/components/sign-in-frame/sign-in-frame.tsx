"use client";

import { type ReactNode, useEffect } from "react";

import { Container, Stack } from "@mui/material";
import { alpha } from "@mui/material/styles";

import type { LanguageLink, PageLanguage, PageWords } from "../../words/words.types";
import { useToastRegionLabel } from "../toast-region";

import { FrameHeader } from "./frame-header";
import { LanguageSwitch } from "./language-switch";

export type SignInFrameProps = {
  language: PageLanguage;
  words: PageWords["frame"];
  languages: LanguageLink[];
  title: string;
  line?: string;
  text?: string;
  smallLine?: string;
  isLive?: boolean;
  children: ReactNode;
};

const LAYOUT_LANGUAGE = "en";

const useDocumentLanguage = (code: string): void => {
  useEffect(() => {
    document.documentElement.lang = code;

    return () => {
      document.documentElement.lang = LAYOUT_LANGUAGE;
    };
  }, [code]);
};

export const SignInFrame = ({
  language,
  words,
  languages,
  title,
  line,
  text,
  smallLine,
  isLive = false,
  children,
}: SignInFrameProps) => {
  useDocumentLanguage(language.code);
  useToastRegionLabel(words.notifications);

  return (
    <Stack
      lang={language.code}
      justifyContent="center"
      sx={{
        minHeight: "100dvh",
        py: 3,
        background: (theme) =>
          `radial-gradient(ellipse at 50% 20%, ${alpha(theme.palette.primary.main, 0.08)}, transparent 70%)`,
      }}
    >
      <Container maxWidth="sm">
        <Stack spacing={5} alignItems="center">
          <FrameHeader
            title={title}
            line={line}
            text={text}
            smallLine={smallLine}
            isLive={isLive}
          />

          {children}

          <LanguageSwitch label={words.changeLanguage} languages={languages} />
        </Stack>
      </Container>
    </Stack>
  );
};
