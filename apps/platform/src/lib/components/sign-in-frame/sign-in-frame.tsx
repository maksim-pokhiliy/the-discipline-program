"use client";

import { type ReactNode } from "react";

import { type LanguageLink, type PageLanguage, type PageWords } from "../../words/words.types";

export type SignInFrameProps = {
  language: PageLanguage;
  words: PageWords["frame"];
  languages: LanguageLink[];
  title: string;
  line: string;
  text?: string;
  smallLine?: string;
  isLive?: boolean;
  children: ReactNode;
};

export const SignInFrame = (_props: SignInFrameProps) => null;
