import { type LocaleCode } from "@repo/contracts/cms/locale";
import { type SectionDefaults, type SitePageData } from "@repo/contracts/cms/pages";

import { type LocalizedText } from "./localized-text";

export type ChromeSection<TWord extends string> = Readonly<{
  locale: LocaleCode;
  words: Readonly<Record<TWord, LocalizedText>>;
}>;

export type SiteChrome = Readonly<{
  navigation: ChromeSection<keyof SectionDefaults["site:navigation"]>;
  footer: ChromeSection<keyof SectionDefaults["site:footer"]>;
  leadForm: ChromeSection<keyof SectionDefaults["site:leadForm"]>;
  errors: ChromeSection<keyof SectionDefaults["site:errors"]>;
}>;

export const resolveSiteChrome = (_page: SitePageData | null): SiteChrome => {
  throw new Error("resolveSiteChrome is not implemented");
};
