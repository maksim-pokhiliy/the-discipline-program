import { section } from "./script-cli";
import { EXPECT_PLAN_FLAG } from "./script-target-guard";
import { type ApplyResult, type WriteStatus } from "./site-chrome-seed-apply";
import { chromeSeedDigest } from "./site-chrome-seed-digest";
import {
  type ChromeSeedPlan,
  hasNothingToDo,
  plannedWrites,
  REASONS,
  type SectionPlan,
  type WordPlan,
} from "./site-chrome-seed-plan";
import { SEED_LANGUAGE } from "./site-chrome-seed-words";

export type ChromeSeedReportMode =
  | { kind: "dry-run" | "stale-plan" }
  | { kind: "applied"; result: ApplyResult }
  | { kind: "partial"; result: ApplyResult; cause: string };

type Headline = ChromeSeedReportMode["kind"] | "nothing-to-do";

const HEADERS = {
  "dry-run": "site chrome seed — DRY RUN, nothing was written",
  "nothing-to-do": "site chrome seed — NOTHING TO DO, nothing was written",
  applied: "site chrome seed — APPLIED",
  partial: "site chrome seed — PARTIAL, a write failed",
  "stale-plan": "site chrome seed — REFUSED, the plan changed since the digest you pinned",
} satisfies Record<Headline, string>;

const STATUS_LABELS = {
  written: "written",
  changed: `left alone, ${REASONS.changedSincePlan}`,
  "english-skipped": `left alone, ${REASONS.englishWriteSkipped}`,
  failed: "NOT WRITTEN, the write failed",
  "not-reached": "NOT WRITTEN, the run stopped before it",
} satisfies Record<WriteStatus, string>;

const headlineOf = (plan: ChromeSeedPlan, mode: ChromeSeedReportMode): Headline =>
  hasNothingToDo(plan) && mode.kind !== "stale-plan" ? "nothing-to-do" : mode.kind;

const resultOf = (mode: ChromeSeedReportMode): ApplyResult | null =>
  "result" in mode ? mode.result : null;

const describeSection = ({ address }: SectionPlan): string =>
  `${address.section} [${address.locale}]`;

const countWords = (plan: ChromeSeedPlan, outcome: WordPlan["outcome"]): string =>
  String(
    plan.sections.flatMap(({ words }) => words).filter((word) => word.outcome === outcome).length,
  );

const languageLine = (plan: ChromeSeedPlan, result: ApplyResult | null): string => {
  if (plan.language === "exists") {
    return (
      `language ${SEED_LANGUAGE.code}: exists, ${plan.isLanguageEnabled ? "enabled" : "disabled"}; ` +
      "its name, order and state stay as they are"
    );
  }

  const subject = `language ${SEED_LANGUAGE.code}: ${SEED_LANGUAGE.name}, disabled`;

  if (result === null) {
    return `${subject} — to create`;
  }

  return `${subject} — ${result.isLanguageReady ? "created" : "NOT CREATED"}`;
};

const writeLabel = (planned: SectionPlan, result: ApplyResult | null): string => {
  const outcome = result?.outcomes.find(({ write }) => write === planned);
  const label = outcome === undefined ? "to write" : STATUS_LABELS[outcome.status];

  return outcome === undefined || outcome.status === "written"
    ? `${label}, the row ends ${planned.endsLive ? "live" : "as a draft"}`
    : label;
};

const groupedWords = (planned: SectionPlan, result: ApplyResult | null): readonly string[] => {
  const groups = new Map<string, string[]>();

  for (const word of planned.words) {
    const label =
      word.outcome === "write" ? writeLabel(planned, result) : `${word.outcome}, ${word.reason}`;

    groups.set(label, [...(groups.get(label) ?? []), word.field]);
  }

  return [...groups].map(([label, fields]) => `${label}: ${fields.join(", ")}`);
};

const visibleAtOnce = (plan: ChromeSeedPlan, result: ApplyResult | null): readonly string[] => {
  if (!plan.isLanguageEnabled) {
    return [];
  }

  const writes =
    result === null
      ? plannedWrites(plan)
      : result.outcomes.filter(({ status }) => status === "written").map(({ write }) => write);

  return writes
    .filter(({ address, endsLive }) => address.locale === SEED_LANGUAGE.code && endsLive)
    .map(describeSection);
};

const digestLine = (plan: ChromeSeedPlan, headline: Headline): string => {
  const digest = chromeSeedDigest(plan);

  return headline === "dry-run" || headline === "stale-plan"
    ? `plan digest ${digest} — pin it on the apply with ${EXPECT_PLAN_FLAG}${digest}`
    : `plan digest ${digest}`;
};

const appliedVerdict = (result: ApplyResult): readonly string[] =>
  result.outcomes.every(({ status }) => status === "written")
    ? ["APPLIED: every word marked as written above is stored, one section at a time."]
    : [
        "APPLIED, except the sections left alone above: somebody saved them while this ran.",
        "Run the dry run again, read it, and apply what it still plans.",
      ];

const verdictLines = (headline: Headline, mode: ChromeSeedReportMode): readonly string[] => {
  if (mode.kind === "stale-plan") {
    return [
      "REFUSED: nothing was written. The plan above is what this database would get now, and it is " +
        "not the plan whose digest was pinned.",
      "Read it as you read the first one, and re-run the apply with the digest printed above.",
    ];
  }

  if (headline === "nothing-to-do") {
    return ["Nothing to do: no word above is left to write, and no row was touched."];
  }

  if (mode.kind === "partial") {
    return [
      `PARTIAL: the run stopped at the first failed write. ${mode.cause}`,
      "What is marked as written above stays. Remove the cause and start again from the dry run: " +
        "the next apply writes what is missing and nothing twice.",
    ];
  }

  if (mode.kind === "applied") {
    return appliedVerdict(mode.result);
  }

  return [
    "CLEAN: re-run with --write --expect-host=<hostname> --expect-database=<name> and the plan " +
      "digest above to apply. Take the host and the database from your own record of the one you " +
      "meant, never from this report.",
  ];
};

export const renderChromeSeedReport = (
  plan: ChromeSeedPlan,
  databaseName: string,
  mode: ChromeSeedReportMode,
): readonly string[] => {
  const headline = headlineOf(plan, mode);
  const result = resultOf(mode);

  return [
    HEADERS[headline],
    `database ${databaseName}`,
    languageLine(plan, result),
    `words planned: write ${countWords(plan, "write")} · kept ${countWords(plan, "kept")} · ` +
      `skipped ${countWords(plan, "skipped")}`,
    digestLine(plan, headline),
    ...plan.sections.flatMap((planned) =>
      section(describeSection(planned), groupedWords(planned, result)),
    ),
    ...section(
      'TRANSLATIONS THAT STOOD AT "ENGLISH IS NEWER" BEFORE THIS RUN',
      plan.sections.filter(({ isBehindEnglish }) => isBehindEnglish).map(describeSection),
    ),
    ...section(
      `VISIBLE AT ONCE, because ${SEED_LANGUAGE.code} is enabled already`,
      visibleAtOnce(plan, result),
    ),
    "",
    ...verdictLines(headline, mode),
  ];
};
