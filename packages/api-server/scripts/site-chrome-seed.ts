import { PrismaClient } from "@prisma/client";

import { type CreateLocaleData } from "@repo/contracts/cms/locale";
import { type UpdatePageSectionData } from "@repo/contracts/cms/pages";

import {
  closeQuietly,
  isEntryPoint,
  runScriptCli,
  type ScriptRunResult,
  withHostWithheld,
} from "./script-cli";
import {
  databaseNameOf,
  EXPECT_DATABASE_FLAG,
  EXPECT_HOST_FLAG,
  EXPECT_PLAN_FLAG,
  hasFlag,
  readExpectedPlan,
  rejectUnknownFlags,
  requireAttestedTarget,
  requireEnv,
  requireExpectedPlan,
  WRITE_FLAG,
} from "./script-target-guard";
import { applyChromeSeed } from "./site-chrome-seed-apply";
import { classifyChromeSeed } from "./site-chrome-seed-classify";
import { chromeSeedDigest } from "./site-chrome-seed-digest";
import {
  type ChromeSeedSnapshot,
  type SectionAddress,
  type StoredSection,
} from "./site-chrome-seed-plan";
import { renderChromeSeedReport } from "./site-chrome-seed-report";
import { readChromeSeedSnapshot, readStoredSection } from "./site-chrome-seed-snapshot";

export type {
  ChromeSeedSnapshot,
  SectionAddress,
  StoredLanguage,
  StoredSection,
} from "./site-chrome-seed-plan";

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

type RunMode =
  | { kind: "dry-run"; pinnedDigest: string | null }
  | { kind: "apply"; pinnedDigest: string };

type ServerWrites = Pick<ChromeSeedSession, "createLanguage" | "writeSection" | "close">;

const loadServerWrites = async (): Promise<ServerWrites> => {
  const [{ prisma }, { cmsLocaleAdminApi }, { createCmsPagesAdminApi }] = await Promise.all([
    import("../src/db/client"),
    import("../src/endpoints/cms/locale/admin"),
    import("../src/endpoints/cms/pages/admin"),
  ]);
  const pages = createCmsPagesAdminApi({ deleteImage: () => Promise.resolve() });

  return {
    createLanguage: async (language) => {
      await cmsLocaleAdminApi.createLocale(language);
    },
    writeSection: (payload) => pages.updateSection(payload),
    close: () => prisma.$disconnect(),
  };
};

const requireSameTarget = (databaseUrl: string): void => {
  if (process.env.DATABASE_URL !== databaseUrl) {
    throw new Error(
      "refusing to run: the server's own section write connects to the DATABASE_URL of this " +
        "process, and that is not the database this run attested. Neither value is printed.",
    );
  }
};

export const openChromeSeedSession = async (databaseUrl: string): Promise<ChromeSeedSession> => {
  requireSameTarget(databaseUrl);

  const client = new PrismaClient({ datasourceUrl: databaseUrl, errorFormat: "minimal" });
  const loaded: { server: Promise<ServerWrites> | null } = { server: null };
  const server = (): Promise<ServerWrites> => (loaded.server ??= loadServerWrites());

  return {
    read: () => readChromeSeedSnapshot(client),
    readSection: (address) => readStoredSection(client, address),
    createLanguage: async (language) => (await server()).createLanguage(language),
    writeSection: async (payload) => (await server()).writeSection(payload),
    close: async () => {
      await client.$disconnect();
      await (await loaded.server)?.close();
    },
  };
};

const resolveMode = (argv: readonly string[]): RunMode =>
  hasFlag(argv, WRITE_FLAG)
    ? { kind: "apply", pinnedDigest: requireExpectedPlan(argv) }
    : { kind: "dry-run", pinnedDigest: readExpectedPlan(argv) };

const lastLineOf = (cause: unknown): string => {
  const message = cause instanceof Error ? cause.message : String(cause);

  return message.trim().split("\n").at(-1) ?? "";
};

const runDryRun = async (
  session: ChromeSeedSession,
  databaseName: string,
  pinnedDigest: string | null,
): Promise<ScriptRunResult> => {
  const plan = classifyChromeSeed(await session.read());
  const isStale = pinnedDigest !== null && chromeSeedDigest(plan) !== pinnedDigest;

  return {
    lines: renderChromeSeedReport(plan, databaseName, { kind: isStale ? "stale-plan" : "dry-run" }),
    isRefused: isStale,
  };
};

const runApply = async (
  session: ChromeSeedSession,
  target: URL,
  pinnedDigest: string,
): Promise<ScriptRunResult> => {
  const databaseName = databaseNameOf(target);
  const plan = classifyChromeSeed(await session.read());

  if (chromeSeedDigest(plan) !== pinnedDigest) {
    return {
      lines: renderChromeSeedReport(plan, databaseName, { kind: "stale-plan" }),
      isRefused: true,
    };
  }

  const result = await applyChromeSeed(session, plan);

  if (result.failure !== null) {
    const cause = withHostWithheld(lastLineOf(result.failure.cause), target.hostname);

    return {
      lines: renderChromeSeedReport(plan, databaseName, { kind: "partial", result, cause }),
      isRefused: true,
    };
  }

  return {
    lines: renderChromeSeedReport(plan, databaseName, { kind: "applied", result }),
    isRefused: false,
  };
};

export const runChromeSeed = async (deps: RunChromeSeedDeps): Promise<ScriptRunResult> => {
  rejectUnknownFlags(deps.argv, [
    WRITE_FLAG,
    EXPECT_HOST_FLAG,
    EXPECT_DATABASE_FLAG,
    EXPECT_PLAN_FLAG,
  ]);

  const databaseUrl = requireEnv(deps.env, "DATABASE_URL");
  const target = requireAttestedTarget(deps.argv, databaseUrl);
  const mode = resolveMode(deps.argv);
  const session = await deps.openSession(databaseUrl);

  try {
    return mode.kind === "apply"
      ? await runApply(session, target, mode.pinnedDigest)
      : await runDryRun(session, databaseNameOf(target), mode.pinnedDigest);
  } finally {
    await closeQuietly(() => session.close());
  }
};

if (isEntryPoint(process.argv[1], import.meta.url)) {
  void runScriptCli({
    run: () =>
      runChromeSeed({
        argv: process.argv,
        env: process.env,
        openSession: openChromeSeedSession,
      }),
    env: process.env,
    writeLine: (line) => {
      console.log(line);
    },
    writeError: (line) => {
      console.error(line);
    },
    fail: () => {
      process.exitCode = 1;
    },
  });
}
