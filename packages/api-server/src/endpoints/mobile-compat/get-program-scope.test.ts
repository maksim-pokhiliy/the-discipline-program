import { afterEach, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { LEGACY_LEVEL_SCALED } from "../../test/golden-fixture";
import {
  ATHLETE_KINDS,
  CLOSED,
  createLinkedPlan,
  createProgramAthlete,
  createProgramPlan,
  enroll,
  type EnrollmentForm,
  LATEST,
  NO_PROGRAM,
  OPEN,
  PAUSED,
  type ProgramAthlete,
  readProgram,
  servedTraining,
  textDay,
  trainingDay,
} from "../../test/mobile-program-fixtures";

const ids = createBillingFixtureIds();

const DATE = "2026-12-10";
const EMPTY_DATE = "2026-12-11";
const EXERCISE = "power snatch";
const DAYS = [trainingDay(DATE, EXERCISE)];

afterEach(async () => {
  await cleanupBillingFixtures(ids);
});

describe.each(ATHLETE_KINDS)("the program of a %s athlete", (kind) => {
  const otherChannel = kind === "GENERAL" ? "INDIVIDUAL" : "GENERAL";

  it("does not change by his closed subscription on a plan that has no link", async () => {
    const athlete = await createProgramAthlete(ids, kind);

    await createLinkedPlan(ids, athlete, DAYS);
    await enroll(ids, await createProgramPlan(ids), athlete, CLOSED);

    expect([await readProgram(athlete, DATE), await readProgram(athlete, EMPTY_DATE)]).toEqual([
      servedTraining(athlete, DATE, EXERCISE),
      NO_PROGRAM,
    ]);
  });

  it("does not change by his closed subscription on a plan linked in the other channel", async () => {
    const athlete = await createProgramAthlete(ids, kind);
    const otherPlanId = await createLinkedPlan(ids, athlete, [], { channel: otherChannel });

    await createLinkedPlan(ids, athlete, DAYS);
    await enroll(ids, otherPlanId, athlete, CLOSED);

    expect([await readProgram(athlete, DATE), await readProgram(athlete, EMPTY_DATE)]).toEqual([
      servedTraining(athlete, DATE, EXERCISE),
      NO_PROGRAM,
    ]);
  });

  it("does not change by his closed subscription on a plan linked for another audience", async () => {
    const athlete = await createProgramAthlete(ids, kind);
    const other = await createProgramAthlete(ids, kind, { legacyLevelId: LEGACY_LEVEL_SCALED });
    const otherPlanId = await createLinkedPlan(ids, other);

    await createLinkedPlan(ids, athlete, DAYS);
    await enroll(ids, otherPlanId, athlete, CLOSED);

    expect([await readProgram(athlete, DATE), await readProgram(athlete, EMPTY_DATE)]).toEqual([
      servedTraining(athlete, DATE, EXERCISE),
      NO_PROGRAM,
    ]);
  });

  it("does not change by the closed subscription of another athlete on the same plan", async () => {
    const athlete = await createProgramAthlete(ids, kind);
    const other = await createProgramAthlete(ids, kind);
    const planId = await createLinkedPlan(ids, athlete, DAYS);

    await enroll(ids, planId, other, CLOSED);

    expect([await readProgram(athlete, DATE), await readProgram(athlete, EMPTY_DATE)]).toEqual([
      servedTraining(athlete, DATE, EXERCISE),
      NO_PROGRAM,
    ]);
  });
});

describe.each<[name: string, form: EnrollmentForm, answer: (athlete: ProgramAthlete) => unknown]>([
  ["closed", CLOSED, (athlete) => textDay(athlete, DATE)],
  ["bought and paused", { ...PAUSED, ...OPEN }, () => NO_PROGRAM],
])("a %s program on a date with trainings for others", (_name, form, answer) => {
  it.each(ATHLETE_KINDS)(
    "gives a %s athlete neither that of another level nor that of another athlete",
    async (kind) => {
      const athlete = await createProgramAthlete(ids, kind);
      const planId = await createLinkedPlan(ids, athlete, DAYS);

      await enroll(ids, planId, athlete, form);

      for (const other of [
        await createProgramAthlete(ids, "GENERAL", { legacyLevelId: LEGACY_LEVEL_SCALED }),
        await createProgramAthlete(ids, "INDIVIDUAL"),
      ]) {
        await createLinkedPlan(ids, other, [
          trainingDay(DATE, "for another", { publishedAt: LATEST }),
        ]);
      }

      expect(await readProgram(athlete, DATE)).toEqual(answer(athlete));
    },
  );
});

describe("a link that names another athlete", () => {
  it("closes by the subscription of the athlete who asks", async () => {
    const athlete = await createProgramAthlete(ids, "INDIVIDUAL");
    const named = await createProgramAthlete(ids, "INDIVIDUAL");
    const planId = await createLinkedPlan(ids, athlete, DAYS, { namedAthleteId: named.userId });

    await enroll(ids, planId, athlete, CLOSED);

    expect(await readProgram(athlete, DATE)).toEqual(textDay(athlete, DATE));
  });

  it("does not close by the subscription of the athlete it names", async () => {
    const athlete = await createProgramAthlete(ids, "INDIVIDUAL");
    const named = await createProgramAthlete(ids, "INDIVIDUAL");
    const planId = await createLinkedPlan(ids, athlete, DAYS, { namedAthleteId: named.userId });

    await enroll(ids, planId, named, CLOSED);

    expect([await readProgram(athlete, DATE), await readProgram(athlete, EMPTY_DATE)]).toEqual([
      servedTraining(athlete, DATE, EXERCISE),
      NO_PROGRAM,
    ]);
  });
});
