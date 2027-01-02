import { DEFAULT_LOCALE_CODE, type LocaleCode, TranslationState } from "@repo/contracts/cms/locale";
import {
  SECTION_DEFAULTS,
  SECTION_FIELD_KINDS,
  updatePageSectionSchema,
} from "@repo/contracts/cms/pages";

import {
  isServedSectionRow,
  readableSectionData,
  sectionTranslationState,
} from "../src/endpoints/cms/pages/page-sections";
import {
  composeTranslatedSection,
  hasWrittenWord,
  isWordWritten,
} from "../src/endpoints/cms/pages/section-translation";

import { storedHashOf } from "./site-chrome-seed-digest";
import {
  type ChromeSeedPlan,
  type ChromeSeedSnapshot,
  type Reason,
  REASONS,
  type SectionPlan,
  type StoredSection,
  type WordPlan,
} from "./site-chrome-seed-plan";
import { SEED_LANGUAGE, SEED_SECTIONS, type SeedSection } from "./site-chrome-seed-words";

type Words = Readonly<Record<string, string>>;
type StoredWords = Readonly<Record<string, unknown>>;
type StoredPair = Readonly<{ english: StoredSection | null; ukrainian: StoredSection | null }>;
type EnglishPlan = Readonly<{ plan: SectionPlan; data: StoredWords; blockedBy: Reason | null }>;

const DEFAULT_WORDS: ReadonlyMap<string, Words> = new Map(Object.entries(SECTION_DEFAULTS));

const planWord = (field: string, stored: StoredWords, blockedBy: Reason | null): WordPlan => {
  if (isWordWritten(stored[field])) {
    return { field, outcome: "kept", reason: REASONS.holdsValue };
  }

  return blockedBy === null
    ? { field, outcome: "write" }
    : { field, outcome: "skipped", reason: blockedBy };
};

const isToWrite = ({ outcome }: WordPlan): boolean => outcome === "write";

const withWrittenWords = (
  stored: StoredWords,
  words: readonly WordPlan[],
  seed: Words,
): StoredWords => ({
  ...stored,
  ...Object.fromEntries(words.filter(isToWrite).map(({ field }) => [field, seed[field]])),
});

const payloadFor = (
  { pageSlug, section }: SeedSection,
  locale: LocaleCode,
  words: readonly WordPlan[],
  data: StoredWords,
): SectionPlan["payload"] =>
  words.some(isToWrite) ? updatePageSectionSchema.parse({ pageSlug, section, locale, data }) : null;

const englishBlock = (
  row: StoredSection | null,
  isReadable: boolean,
  hasContent: boolean,
): Reason | null => {
  if (!isReadable) {
    return REASONS.unreadable;
  }

  if (row !== null && !row.isActive) {
    return REASONS.englishSwitchedOff;
  }

  return hasContent ? null : REASONS.noEnglishContent;
};

const planEnglish = (seed: SeedSection, row: StoredSection | null): EnglishPlan => {
  const { data, isReadable } = readableSectionData(seed.section, row?.data ?? null);
  const defaults = DEFAULT_WORDS.get(seed.section);
  const isBlank = !hasWrittenWord(SECTION_FIELD_KINDS[seed.section], data);
  const candidates = isBlank && defaults !== undefined ? defaults : seed.english;
  const blockedBy = englishBlock(row, isReadable, !isBlank || defaults !== undefined);
  const words = Object.keys(candidates).map((field) => planWord(field, data, blockedBy));
  const nextData = withWrittenWords(data, words, candidates);

  return {
    plan: {
      address: { pageSlug: seed.pageSlug, section: seed.section, locale: DEFAULT_LOCALE_CODE },
      storedHash: storedHashOf(row),
      words,
      payload: payloadFor(seed, DEFAULT_LOCALE_CODE, words, nextData),
      endsLive: true,
      isBehindEnglish: false,
    },
    data: nextData,
    blockedBy,
  };
};

const ukrainianBlock = (isReadable: boolean, english: EnglishPlan): Reason | null => {
  if (!isReadable) {
    return REASONS.unreadable;
  }

  if (english.blockedBy === null || english.blockedBy === REASONS.noEnglishContent) {
    return english.blockedBy;
  }

  return english.plan.words.some(({ outcome }) => outcome === "skipped")
    ? REASONS.englishWriteSkipped
    : english.blockedBy;
};

const isLive = (row: StoredSection | null): boolean =>
  row !== null && row.isActive && isServedSectionRow(row);

const isBehind = ({ english, ukrainian }: StoredPair): boolean =>
  english !== null &&
  ukrainian !== null &&
  sectionTranslationState(ukrainian, english.updatedAt) === TranslationState.ENGLISH_NEWER;

const planUkrainian = (
  seed: SeedSection,
  stored: StoredPair,
  english: EnglishPlan,
): SectionPlan => {
  const row = stored.ukrainian;
  const { data, isReadable } = readableSectionData(seed.section, row?.data ?? null);
  const block = ukrainianBlock(isReadable, english);
  const blockOf = (field: string): Reason | null =>
    block ?? (isWordWritten(english.data[field]) ? null : REASONS.noEnglishWord);
  const fields = Object.keys(seed.ukrainian);
  const proposed = fields.map((field) => planWord(field, data, blockOf(field)));
  const nextData = withWrittenWords(data, proposed, seed.ukrainian);
  const endsLive = composeTranslatedSection(seed.section, english.data, nextData).isActive;
  const words =
    isLive(row) && !endsLive
      ? fields.map((field) => planWord(field, data, blockOf(field) ?? REASONS.wouldBecomeDraft))
      : proposed;

  return {
    address: { pageSlug: seed.pageSlug, section: seed.section, locale: SEED_LANGUAGE.code },
    storedHash: storedHashOf(row),
    words,
    payload: payloadFor(seed, SEED_LANGUAGE.code, words, nextData),
    endsLive,
    isBehindEnglish: isBehind(stored),
  };
};

export const classifyChromeSeed = ({ language, sections }: ChromeSeedSnapshot): ChromeSeedPlan => {
  const planned = SEED_SECTIONS.map((seed) => {
    const storedIn = (locale: LocaleCode): StoredSection | null =>
      sections.find((row) => row.section === seed.section && row.locale === locale) ?? null;
    const stored = {
      english: storedIn(DEFAULT_LOCALE_CODE),
      ukrainian: storedIn(SEED_LANGUAGE.code),
    };
    const english = planEnglish(seed, stored.english);

    return { english: english.plan, ukrainian: planUkrainian(seed, stored, english) };
  });

  return {
    language: language === null ? "create" : "exists",
    isLanguageEnabled: language?.isEnabled ?? false,
    sections: [
      ...planned.map(({ english }) => english),
      ...planned.map(({ ukrainian }) => ukrainian),
    ],
  };
};
