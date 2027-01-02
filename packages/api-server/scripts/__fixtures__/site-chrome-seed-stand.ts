import { type MarketingPageSection, type Prisma } from "@prisma/client";
import { afterAll, beforeAll, beforeEach } from "vitest";

import { DEFAULT_LOCALE_CODE, type LocaleCode } from "@repo/contracts/cms/locale";
import { type PageSlug, type SectionSchemaKey } from "@repo/contracts/cms/pages";

import {
  captureMarketingPagesState,
  clearMarketingPagesState,
  type MarketingPagesState,
  restoreMarketingPagesState,
} from "../../src/endpoints/cms/pages/__fixtures__/marketing-pages-state";
import { cleanupRaw } from "../../src/test/helpers";
import { type ScriptRunResult } from "../script-cli";
import { authorityOf, databaseNameOf, parseTarget } from "../script-target-guard";
import { openChromeSeedSession, runChromeSeed, type RunChromeSeedDeps } from "../site-chrome-seed";

const DIGEST_PATTERN = /digest\W+([0-9a-f]{12})\b/i;
const STORED_AT = new Date("2026-01-01T00:00:00.000Z");

export const UK = "uk";

type RowOptions = { locale?: LocaleCode; isActive?: boolean; updatedAt?: Date };

const databaseUrl = (): string => process.env.DATABASE_URL ?? "";

const attested = (): string[] => {
  const target = parseTarget(databaseUrl());

  return [`--expect-host=${authorityOf(target)}`, `--expect-database=${databaseNameOf(target)}`];
};

export const textOf = ({ lines }: ScriptRunResult): string => lines.join("\n");

export const runSeed = (
  flags: readonly string[] = [],
  openSession: RunChromeSeedDeps["openSession"] = openChromeSeedSession,
): Promise<ScriptRunResult> =>
  runChromeSeed({
    argv: ["node", "site-chrome-seed.ts", ...attested(), ...flags],
    env: process.env,
    openSession,
  });

export const digestOf = (result: ScriptRunResult): string => {
  const digest = DIGEST_PATTERN.exec(textOf(result))?.[1];

  if (digest === undefined) {
    throw new Error(`no plan digest in:\n${textOf(result)}`);
  }

  return digest;
};

export const applySeed = async (
  openSession?: RunChromeSeedDeps["openSession"],
): Promise<ScriptRunResult> => {
  const digest = digestOf(await runSeed());

  return runSeed(["--write", `--expect-plan=${digest}`], openSession);
};

export const storeSection = async (
  pageSlug: PageSlug,
  section: SectionSchemaKey,
  data: Prisma.InputJsonValue,
  { locale = DEFAULT_LOCALE_CODE, isActive = true, updatedAt = STORED_AT }: RowOptions = {},
): Promise<void> => {
  await cleanupRaw.marketingPage.createMany({
    data: [{ slug: pageSlug, title: pageSlug }],
    skipDuplicates: true,
  });

  const where = { pageSlug, section, locale };
  const row = { data, isActive, updatedAt };

  await cleanupRaw.marketingPageSection.upsert({
    where: { pageSlug_section_locale: where },
    create: { ...where, ...row },
    update: row,
  });
};

export const storeUkrainian = (
  overrides: Partial<Prisma.MarketingLocaleUncheckedCreateInput> = {},
) =>
  cleanupRaw.marketingLocale.create({
    data: { code: UK, name: "Українська", isEnabled: false, sortOrder: 1, ...overrides },
  });

export const readRow = (
  section: SectionSchemaKey,
  locale: LocaleCode = DEFAULT_LOCALE_CODE,
): Promise<MarketingPageSection | null> =>
  cleanupRaw.marketingPageSection.findFirst({ where: { section, locale } });

export const readEveryRow = async () => ({
  languages: await cleanupRaw.marketingLocale.findMany({ orderBy: { code: "asc" } }),
  pages: await cleanupRaw.marketingPage.findMany({ orderBy: { slug: "asc" } }),
  sections: await cleanupRaw.marketingPageSection.findMany({
    orderBy: [{ section: "asc" }, { locale: "asc" }],
  }),
});

export const setupChromeSeedState = (): void => {
  let snapshot: MarketingPagesState;

  beforeAll(async () => {
    snapshot = await captureMarketingPagesState();
  });

  beforeEach(async () => {
    await clearMarketingPagesState();
  });

  afterAll(async () => {
    await restoreMarketingPagesState(snapshot);
  });
};
