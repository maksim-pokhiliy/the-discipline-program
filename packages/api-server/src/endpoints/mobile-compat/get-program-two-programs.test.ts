import { afterEach, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import {
  ATHLETE_KINDS,
  type AthleteKind,
  CLOSED,
  createLinkedPlan,
  createProgramAthlete,
  enroll,
  type EnrollmentForm,
  LATER,
  LATEST,
  LONG_AGO,
  NO_PROGRAM,
  OPEN,
  PAUSED,
  type ProgramAthlete,
  readProgram,
  REMOVED,
  servedTraining,
  textDay,
  trainingDay,
} from "../../test/mobile-program-fixtures";

const ids = createBillingFixtureIds();

const FIRST_PUBLISHED_LAST = "2026-12-10";
const SECOND_PUBLISHED_LAST = "2026-12-11";
const LONE_DATE = "2026-12-12";
const FIRST_ID = 71;
const SECOND_ID = 72;

const WITHOUT_SUBSCRIPTION: EnrollmentForm = {};

const createAthleteOfTwoPlans = async (
  kind: AthleteKind,
  first: EnrollmentForm,
  second: EnrollmentForm | null,
): Promise<ProgramAthlete> => {
  const athlete = await createProgramAthlete(ids, kind);
  const firstPlanId = await createLinkedPlan(ids, athlete, [
    trainingDay(FIRST_PUBLISHED_LAST, "first", { legacyRowId: FIRST_ID, publishedAt: LATEST }),
    trainingDay(SECOND_PUBLISHED_LAST, "first", { legacyRowId: FIRST_ID, publishedAt: LONG_AGO }),
    trainingDay(LONE_DATE, "first", { legacyRowId: FIRST_ID, publishedAt: LATEST }),
  ]);
  const secondPlanId = await createLinkedPlan(ids, athlete, [
    trainingDay(FIRST_PUBLISHED_LAST, "second", { legacyRowId: SECOND_ID, publishedAt: LATER }),
    trainingDay(SECOND_PUBLISHED_LAST, "second", { legacyRowId: SECOND_ID, publishedAt: LATER }),
  ]);

  await enroll(ids, firstPlanId, athlete, first);

  if (second) {
    await enroll(ids, secondPlanId, athlete, second);
  }

  return athlete;
};

const readDates = async (athlete: ProgramAthlete) => ({
  firstPublishedLast: await readProgram(athlete, FIRST_PUBLISHED_LAST),
  firstPublishedFirst: await readProgram(athlete, SECOND_PUBLISHED_LAST),
  onlyTheFirstHasADay: await readProgram(athlete, LONE_DATE),
});

const secondServed = (athlete: ProgramAthlete, date: string) =>
  servedTraining(athlete, date, "second", SECOND_ID);

afterEach(async () => {
  await cleanupBillingFixtures(ids);
});

describe.each(ATHLETE_KINDS)("two programs of a %s athlete", (kind) => {
  it("give the day of the open one, whichever was published last, and no program without it", async () => {
    const athlete = await createAthleteOfTwoPlans(kind, CLOSED, OPEN);

    expect(await readDates(athlete)).toEqual({
      firstPublishedLast: secondServed(athlete, FIRST_PUBLISHED_LAST),
      firstPublishedFirst: secondServed(athlete, SECOND_PUBLISHED_LAST),
      onlyTheFirstHasADay: NO_PROGRAM,
    });
  });

  it("give the text when both are closed", async () => {
    const athlete = await createAthleteOfTwoPlans(kind, CLOSED, CLOSED);

    expect(await readDates(athlete)).toEqual({
      firstPublishedLast: textDay(athlete, FIRST_PUBLISHED_LAST),
      firstPublishedFirst: textDay(athlete, SECOND_PUBLISHED_LAST),
      onlyTheFirstHasADay: textDay(athlete, LONE_DATE),
    });
  });
});

describe("a closed program beside one without a subscription", () => {
  it("gives the day of an active one and no program without it", async () => {
    const athlete = await createAthleteOfTwoPlans("GENERAL", CLOSED, WITHOUT_SUBSCRIPTION);

    expect(await readDates(athlete)).toEqual({
      firstPublishedLast: secondServed(athlete, FIRST_PUBLISHED_LAST),
      firstPublishedFirst: secondServed(athlete, SECOND_PUBLISHED_LAST),
      onlyTheFirstHasADay: NO_PROGRAM,
    });
  });

  it.each<[name: string, form: EnrollmentForm | null]>([
    ["a paused one", PAUSED],
    ["a removed one", REMOVED],
    ["one without an enrollment", null],
  ])("gives the day of %s and the text without it", async (_name, form) => {
    const athlete = await createAthleteOfTwoPlans("GENERAL", CLOSED, form);

    expect(await readDates(athlete)).toEqual({
      firstPublishedLast: secondServed(athlete, FIRST_PUBLISHED_LAST),
      firstPublishedFirst: secondServed(athlete, SECOND_PUBLISHED_LAST),
      onlyTheFirstHasADay: textDay(athlete, LONE_DATE),
    });
  });
});

describe.each<[name: string, form: EnrollmentForm]>([
  ["paused with an open subscription", { ...PAUSED, ...OPEN }],
  ["paused with a closed subscription", { ...PAUSED, ...CLOSED }],
  ["removed with an open subscription", { ...REMOVED, ...OPEN }],
  ["removed with a closed subscription", { ...REMOVED, ...CLOSED }],
])("a program %s", (_name, form) => {
  it("gives no program on a date with its day", async () => {
    const athlete = await createProgramAthlete(ids, "GENERAL");
    const planId = await createLinkedPlan(ids, athlete, [trainingDay(LONE_DATE, "withdrawn")]);

    await enroll(ids, planId, athlete, form);

    expect(await readProgram(athlete, LONE_DATE)).toEqual(NO_PROGRAM);
  });

  it("leaves the days to an open program and gives no program without them", async () => {
    const athlete = await createAthleteOfTwoPlans("GENERAL", form, OPEN);

    expect(await readDates(athlete)).toEqual({
      firstPublishedLast: secondServed(athlete, FIRST_PUBLISHED_LAST),
      firstPublishedFirst: secondServed(athlete, SECOND_PUBLISHED_LAST),
      onlyTheFirstHasADay: NO_PROGRAM,
    });
  });

  it("leaves the text of a closed program in place", async () => {
    const athlete = await createAthleteOfTwoPlans("GENERAL", form, CLOSED);

    expect(await readDates(athlete)).toEqual({
      firstPublishedLast: textDay(athlete, FIRST_PUBLISHED_LAST),
      firstPublishedFirst: textDay(athlete, SECOND_PUBLISHED_LAST),
      onlyTheFirstHasADay: textDay(athlete, LONE_DATE),
    });
  });
});
