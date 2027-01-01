import { type LocaleCode } from "@repo/contracts/cms/locale";
import { marketingPagePath, PAGE_SLUG_PATH_MAP, PageSlug } from "@repo/contracts/cms/pages";

import { TRANSLATED_PAGES } from "@app/lib/config";

import { localizedHref } from "./localized-href";

export type LanguageHrefInput = {
  pathname: string;
  search: string;
  from: LocaleCode;
  to: LocaleCode;
};

const queryOf = (search: string): string => {
  const query = search.replace(/^\?/, "");

  return query === "" ? "" : `?${query}`;
};

export const languageHref = ({ pathname, search, from, to }: LanguageHrefInput): string => {
  const query = queryOf(search);

  if (from === to) {
    return `${pathname}${query}`;
  }

  const page = TRANSLATED_PAGES.find((slug) => marketingPagePath(slug, from) === pathname);

  return page === undefined
    ? marketingPagePath(PageSlug.HOME, to)
    : localizedHref(`${PAGE_SLUG_PATH_MAP[page]}${query}`, to);
};
