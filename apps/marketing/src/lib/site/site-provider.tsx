"use client";

import { type ReactNode } from "react";

import { type LocaleCode, type PublicLocale } from "@repo/contracts/cms/locale";

import { type SiteChrome } from "./site-chrome";

export type SiteData = Readonly<{
  locale: LocaleCode;
  languages: readonly PublicLocale[];
  chrome: SiteChrome;
}>;

export type SiteProviderProps = {
  site: SiteData;
  children: ReactNode;
};

export const SiteProvider = (_props: SiteProviderProps): ReactNode => null;
