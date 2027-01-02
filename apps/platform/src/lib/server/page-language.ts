import type { Metadata } from "next";
import { cookies } from "next/headers";

import { LANGUAGE_COOKIE, LANGUAGE_PARAM } from "../language-choice";
import { DEFAULT_PAGE_LANGUAGE, isPageLanguage, listPageLanguages, pageSetOf } from "../words";
import { type LanguageLink, type PageLanguage, type PageWords } from "../words/words.types";

export type PageSearchParams = Record<string, string | string[] | undefined>;

type SpokenPage = { language: PageLanguage; languages: LanguageLink[]; words: PageWords };

export const firstValueOf = (value: string | string[] | undefined): string | null =>
  (Array.isArray(value) ? value[0] : value) ?? null;

const linkTo = (query: PageSearchParams, code: string): string => {
  const params = new URLSearchParams(
    Object.entries(query)
      .filter(([name]) => name !== LANGUAGE_PARAM)
      .flatMap(([name, value]) => [value ?? []].flat().map((single) => [name, single])),
  );

  params.append(LANGUAGE_PARAM, code);

  return `?${params.toString()}`;
};

export const readPageLanguage = async (
  searchParams: Promise<PageSearchParams>,
): Promise<PageLanguage> => {
  const query = await searchParams;
  const chosen = (await cookies()).get(LANGUAGE_COOKIE)?.value;
  const code =
    [firstValueOf(query[LANGUAGE_PARAM]), chosen].find(isPageLanguage) ?? DEFAULT_PAGE_LANGUAGE;

  return { code, tag: pageSetOf(code).tag };
};

export const readSpokenPage = async (
  searchParams: Promise<PageSearchParams>,
): Promise<SpokenPage> => {
  const language = await readPageLanguage(searchParams);
  const query = await searchParams;
  const languages = listPageLanguages()
    .filter(({ code }) => code !== language.code)
    .map(({ code, name }) => ({ code, name, href: linkTo(query, code) }));

  return { language, languages, words: pageSetOf(language.code).words };
};

export const readPageMetadata = async (
  searchParams: Promise<PageSearchParams>,
): Promise<Metadata> => {
  const { title, description } = pageSetOf((await readPageLanguage(searchParams)).code).words.frame;

  return { title, description };
};
