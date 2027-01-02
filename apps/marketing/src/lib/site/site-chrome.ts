import { DEFAULT_LOCALE_CODE, type LocaleCode } from "@repo/contracts/cms/locale";
import {
  PageSlug,
  SECTION_DEFAULTS,
  type SectionDefaults,
  type SitePageData,
} from "@repo/contracts/cms/pages";

import { type LocalizedText, localizedText } from "./localized-text";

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

type ChromeWords<TWord extends string> = Readonly<Record<TWord, string>>;
type StoredWords<TWord extends string> = Readonly<Partial<Record<TWord, string | undefined>>>;
type WordReader<TWord extends string> = (word: TWord) => LocalizedText;

const wordReader =
  <TWord extends string>(
    stored: StoredWords<TWord> | null,
    servedLocale: LocaleCode | null,
    defaults: ChromeWords<TWord>,
  ): WordReader<TWord> =>
  (word) =>
    localizedText(stored?.[word], servedLocale, defaults[word]);

const resolveNavigation = (page: SitePageData | null): SiteChrome["navigation"] => {
  const servedLocale = page?.servedLocales.navigation ?? null;
  const read = wordReader(
    page?.navigation ?? null,
    servedLocale,
    SECTION_DEFAULTS["site:navigation"],
  );

  return {
    locale: servedLocale ?? DEFAULT_LOCALE_CODE,
    words: {
      home: read(PageSlug.HOME),
      storefront: read(PageSlug.STOREFRONT),
      about: read(PageSlug.ABOUT),
      blog: read(PageSlug.BLOG),
      faq: read(PageSlug.FAQ),
      contact: read(PageSlug.CONTACT),
      offer: read(PageSlug.OFFER),
      navigationLabel: read("navigationLabel"),
      openMenuLabel: read("openMenuLabel"),
      closeMenuLabel: read("closeMenuLabel"),
      languageSwitchLabel: read("languageSwitchLabel"),
      loadingLabel: read("loadingLabel"),
      skipToContentLabel: read("skipToContentLabel"),
    },
  };
};

const resolveFooter = (page: SitePageData | null): SiteChrome["footer"] => {
  const servedLocale = page?.servedLocales.footer ?? null;
  const read = wordReader(page?.footer ?? null, servedLocale, SECTION_DEFAULTS["site:footer"]);

  return {
    locale: servedLocale ?? DEFAULT_LOCALE_CODE,
    words: {
      tagline: read("tagline"),
      subcopy: read("subcopy"),
      rightsLabel: read("rightsLabel"),
      originLabel: read("originLabel"),
    },
  };
};

const resolveLeadForm = (page: SitePageData | null): SiteChrome["leadForm"] => {
  const servedLocale = page?.servedLocales.leadForm ?? null;
  const read = wordReader(page?.leadForm ?? null, servedLocale, SECTION_DEFAULTS["site:leadForm"]);

  return {
    locale: servedLocale ?? DEFAULT_LOCALE_CODE,
    words: {
      title: read("title"),
      productPrefix: read("productPrefix"),
      nameLabel: read("nameLabel"),
      contactLabel: read("contactLabel"),
      messageLabel: read("messageLabel"),
      submitLabel: read("submitLabel"),
      sendingLabel: read("sendingLabel"),
      successTitle: read("successTitle"),
      successMessage: read("successMessage"),
      sendAnotherLabel: read("sendAnotherLabel"),
      errorMessage: read("errorMessage"),
      contactRequiredMessage: read("contactRequiredMessage"),
    },
  };
};

const resolveErrors = (page: SitePageData | null): SiteChrome["errors"] => {
  const servedLocale = page?.servedLocales.errors ?? null;
  const read = wordReader(page?.errors ?? null, servedLocale, SECTION_DEFAULTS["site:errors"]);

  return {
    locale: servedLocale ?? DEFAULT_LOCALE_CODE,
    words: {
      notFoundTitle: read("notFoundTitle"),
      errorGlyph: read("errorGlyph"),
      errorTitle: read("errorTitle"),
      errorIdLabel: read("errorIdLabel"),
      retryLabel: read("retryLabel"),
      homeLabel: read("homeLabel"),
    },
  };
};

export const resolveSiteChrome = (page: SitePageData | null): SiteChrome => ({
  navigation: resolveNavigation(page),
  footer: resolveFooter(page),
  leadForm: resolveLeadForm(page),
  errors: resolveErrors(page),
});
