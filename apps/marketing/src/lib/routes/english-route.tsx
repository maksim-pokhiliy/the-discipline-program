import { type ReactElement } from "react";

import { type Metadata } from "next";

import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";

import { type SitePage } from "./define-site-page";

export type EnglishRoute = {
  generateMetadata: () => Promise<Metadata>;
  Page: () => Promise<ReactElement>;
};

export const englishRoute = (page: SitePage): EnglishRoute => ({
  generateMetadata: () => page.readMetadata(DEFAULT_LOCALE_CODE),
  Page: () => page.render(DEFAULT_LOCALE_CODE),
});
