import { storedHashOf } from "./site-chrome-seed-digest";
import {
  type ChromeSeedPlan,
  type PlannedWrite,
  plannedWrites,
  type SectionAddress,
  type StoredSection,
} from "./site-chrome-seed-plan";
import { SEED_LANGUAGE } from "./site-chrome-seed-words";

export type WriteStatus = "written" | "changed" | "english-skipped" | "failed" | "not-reached";

export type WriteOutcome = Readonly<{ write: PlannedWrite; status: WriteStatus }>;

export type ChromeSeedFailure = Readonly<{ cause: unknown }>;

export type ApplyResult = Readonly<{
  isLanguageReady: boolean;
  outcomes: readonly WriteOutcome[];
  failure: ChromeSeedFailure | null;
}>;

export type ChromeSeedWriter = Readonly<{
  readSection: (address: SectionAddress) => Promise<StoredSection | null>;
  createLanguage: (language: typeof SEED_LANGUAGE) => Promise<void>;
  writeSection: (payload: PlannedWrite["payload"]) => Promise<void>;
}>;

const notReached = (writes: readonly PlannedWrite[]): WriteOutcome[] =>
  writes.map((write) => ({ write, status: "not-reached" }));

const isEnglishLeftAlone = (write: PlannedWrite, done: readonly WriteOutcome[]): boolean =>
  done.some(
    (outcome) =>
      outcome.write.address.section === write.address.section && outcome.status !== "written",
  );

const writeOne = async (
  writer: ChromeSeedWriter,
  write: PlannedWrite,
  done: readonly WriteOutcome[],
): Promise<WriteStatus> => {
  if (isEnglishLeftAlone(write, done)) {
    return "english-skipped";
  }

  const current = await writer.readSection(write.address);

  if (storedHashOf(current) !== write.storedHash) {
    return "changed";
  }

  await writer.writeSection(write.payload);

  return "written";
};

export const applyChromeSeed = async (
  writer: ChromeSeedWriter,
  plan: ChromeSeedPlan,
): Promise<ApplyResult> => {
  const writes = plannedWrites(plan);
  const outcomes: WriteOutcome[] = [];

  if (plan.language === "create") {
    try {
      await writer.createLanguage(SEED_LANGUAGE);
    } catch (cause: unknown) {
      return { isLanguageReady: false, outcomes: notReached(writes), failure: { cause } };
    }
  }

  for (const [index, write] of writes.entries()) {
    try {
      outcomes.push({ write, status: await writeOne(writer, write, outcomes) });
    } catch (cause: unknown) {
      return {
        isLanguageReady: true,
        outcomes: [
          ...outcomes,
          { write, status: "failed" },
          ...notReached(writes.slice(index + 1)),
        ],
        failure: { cause },
      };
    }
  }

  return { isLanguageReady: true, outcomes, failure: null };
};
