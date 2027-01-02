import { type MarketingLocale, type MarketingPageSection } from "@prisma/client";

import { type LocaleCode } from "@repo/contracts/cms/locale";
import {
  type PageSlug,
  type SectionSchemaKey,
  type UpdatePageSectionData,
} from "@repo/contracts/cms/pages";

export type StoredLanguage = Pick<MarketingLocale, "code" | "name" | "isEnabled">;

export type StoredSection = Pick<
  MarketingPageSection,
  "pageSlug" | "section" | "locale" | "data" | "isActive" | "updatedAt"
>;

export type ChromeSeedSnapshot = Readonly<{
  language: StoredLanguage | null;
  sections: readonly StoredSection[];
}>;

export type SectionAddress = Readonly<{
  pageSlug: PageSlug;
  section: SectionSchemaKey;
  locale: LocaleCode;
}>;

export const REASONS = {
  holdsValue: "the word already holds a value",
  noEnglishContent: "the English section has no content yet",
  unreadable: "the stored section cannot be read",
  englishSwitchedOff: "the English section is switched off",
  noEnglishWord: "the word has no English counterpart",
  wouldBecomeDraft: "a live translation would become a draft",
  changedSincePlan: "the section changed since the plan",
  englishWriteSkipped: "the English write of this section was skipped",
} as const;

export type Reason = (typeof REASONS)[keyof typeof REASONS];

export type WordPlan = Readonly<
  | { field: string; outcome: "write" }
  | { field: string; outcome: "kept" | "skipped"; reason: Reason }
>;

export type SectionPlan = Readonly<{
  address: SectionAddress;
  storedHash: string;
  words: readonly WordPlan[];
  payload: UpdatePageSectionData | null;
  endsLive: boolean;
  isBehindEnglish: boolean;
}>;

export type PlannedWrite = SectionPlan & Readonly<{ payload: UpdatePageSectionData }>;

export type ChromeSeedPlan = Readonly<{
  language: "create" | "exists";
  isLanguageEnabled: boolean;
  sections: readonly SectionPlan[];
}>;

const isPlannedWrite = (section: SectionPlan): section is PlannedWrite => section.payload !== null;

export const plannedWrites = (plan: ChromeSeedPlan): readonly PlannedWrite[] =>
  plan.sections.filter(isPlannedWrite);

export const hasNothingToDo = (plan: ChromeSeedPlan): boolean =>
  plan.language === "exists" && plannedWrites(plan).length === 0;
