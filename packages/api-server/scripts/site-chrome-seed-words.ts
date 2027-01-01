import { type CreateLocaleData } from "@repo/contracts/cms/locale";
import { type PageSlug, type SectionSchemaKey } from "@repo/contracts/cms/pages";

export type SeedSection = Readonly<{
  pageSlug: PageSlug;
  section: SectionSchemaKey;
  english: Readonly<Record<string, string>>;
  ukrainian: Readonly<Record<string, string>>;
}>;

export const SEED_LANGUAGE: Readonly<CreateLocaleData> = { code: "uk", name: "Українська" };

export const SEED_SECTIONS: readonly SeedSection[] = [];
