import type { WordsLike } from "@repo/shared";

import type { enWords } from "./en";

export type PageWords = WordsLike<typeof enWords>;

export type PageSet = { name: string; tag: string; words: PageWords };

export type PageLanguage = { code: string; tag: string };

export type LanguageLink = { code: string; name: string; href: string };
