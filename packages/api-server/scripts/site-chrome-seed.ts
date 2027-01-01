import { type MarketingLocale, type MarketingPageSection } from "@prisma/client";

import { type CreateLocaleData, type LocaleCode } from "@repo/contracts/cms/locale";
import {
  type PageSlug,
  type SectionSchemaKey,
  type UpdatePageSectionData,
} from "@repo/contracts/cms/pages";

import { type ScriptRunResult } from "./script-cli";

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

export type ChromeSeedSession = {
  read: () => Promise<ChromeSeedSnapshot>;
  readSection: (address: SectionAddress) => Promise<StoredSection | null>;
  createLanguage: (language: CreateLocaleData) => Promise<void>;
  writeSection: (payload: UpdatePageSectionData) => Promise<void>;
  close: () => Promise<void>;
};

export type RunChromeSeedDeps = {
  argv: readonly string[];
  env: Record<string, string | undefined>;
  openSession: (databaseUrl: string) => Promise<ChromeSeedSession>;
};

export const openChromeSeedSession = async (_databaseUrl: string): Promise<ChromeSeedSession> => {
  throw new Error("openChromeSeedSession is not implemented");
};

export const runChromeSeed = async (_deps: RunChromeSeedDeps): Promise<ScriptRunResult> => {
  throw new Error("runChromeSeed is not implemented");
};
