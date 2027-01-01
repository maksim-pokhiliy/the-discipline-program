"use client";

import { type LocaleCode } from "@repo/contracts/cms/locale";

import { type SiteData } from "./site-provider";

export type Site = SiteData &
  Readonly<{
    href: (stored: string) => string;
    langAttribute: (own: LocaleCode, enclosing?: LocaleCode) => LocaleCode | undefined;
  }>;

export const useSite = (): Site => {
  throw new Error("useSite is not implemented");
};
