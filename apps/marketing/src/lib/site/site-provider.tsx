"use client";

import { type ReactNode, useMemo } from "react";

import { langAttribute } from "./lang-attribute";
import { localizedHref } from "./localized-href";
import { type Site, SiteContext, type SiteData } from "./site-context";

export type { SiteData } from "./site-context";

export type SiteProviderProps = {
  site: SiteData;
  children: ReactNode;
};

export const SiteProvider = ({ site, children }: SiteProviderProps): ReactNode => {
  const value = useMemo<Site>(
    () => ({
      ...site,
      href: (stored) => localizedHref(stored, site.locale),
      langAttribute: (own, enclosing) => langAttribute(own, site.locale, enclosing),
    }),
    [site],
  );

  return <SiteContext value={value}>{children}</SiteContext>;
};
