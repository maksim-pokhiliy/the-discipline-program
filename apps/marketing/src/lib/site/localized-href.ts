import { DEFAULT_LOCALE_CODE, type LocaleCode, localeCodeSchema } from "@repo/contracts/cms/locale";
import { PAGE_SLUG_PATH_MAP, PageSlug } from "@repo/contracts/cms/pages";

const INTERNAL_PATH = /^\/(?!\/)(?<segment>[^/?#]*)(?<rest>.*)$/s;
const UNTRANSLATED_SEGMENT = PAGE_SLUG_PATH_MAP[PageSlug.BLOG].slice(1);

const isPrefixable = (segment: string): boolean =>
  segment !== UNTRANSLATED_SEGMENT && !localeCodeSchema.safeParse(segment).success;

export const localizedHref = (href: string, locale: LocaleCode): string => {
  const { segment, rest } = INTERNAL_PATH.exec(href)?.groups ?? {};

  if (locale === DEFAULT_LOCALE_CODE || segment === undefined || !isPrefixable(segment)) {
    return href;
  }

  return segment === "" ? `/${locale}${rest}` : `/${locale}${href}`;
};
