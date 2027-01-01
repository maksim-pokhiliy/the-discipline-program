"use client";

import { createContext } from "react";

import { type LocaleCode, type PublicLocale } from "@repo/contracts/cms/locale";

import { type SiteChrome } from "./site-chrome";

export type SiteData = Readonly<{
  locale: LocaleCode;
  languages: readonly PublicLocale[];
  chrome: SiteChrome;
}>;

export type Site = SiteData &
  Readonly<{
    href: (stored: string) => string;
    langAttribute: (own: LocaleCode, enclosing?: LocaleCode) => LocaleCode | undefined;
  }>;

export const SiteContext = createContext<Site | null>(null);
