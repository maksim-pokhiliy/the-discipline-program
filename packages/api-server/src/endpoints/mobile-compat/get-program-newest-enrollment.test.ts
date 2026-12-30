import { EnrollmentStatus } from "@prisma/client";
import { afterEach, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import {
  closedSubscription,
  createLinkedPlan,
  createProgramAthlete,
  deletePlan,
  enroll,
  type EnrollmentForm,
  LATER,
  LATEST,
  LONG_AGO,
  NO_PROGRAM,
  openSubscription,
  PAUSED,
  type ProgramAthlete,
  readProgram,
  servedTraining,
  textDay,
  trainingDay,
} from "../../test/mobile-program-fixtures";

const ids = createBillingFixtureIds();

const DATE = "2026-12-10";
const EXERCISE = "front squat";

const REMOVED_AGAIN_AT = new Date("2026-10-01T09:00:00.000Z");

const removedAt = (deletedAt: Date): EnrollmentForm => ({
  status: EnrollmentStatus.REMOVED,
  deletedAt,
});

const CLOSED: EnrollmentForm = { subscription: closedSubscription() };
const OPEN: EnrollmentForm = { subscription: openSubscription() };
const FIRST: EnrollmentForm = { ...removedAt(LATER), createdAt: LONG_AGO };
const AGAIN: EnrollmentForm = { createdAt: LATEST };
const REMOVED_AGAIN: EnrollmentForm = { ...AGAIN, ...removedAt(REMOVED_AGAIN_AT) };

const createAthleteWith = async (
  rows: EnrollmentForm[],
): Promise<{ athlete: ProgramAthlete; planId: string }> => {
  const athlete = await createProgramAthlete(ids, "GENERAL");
  const planId = await createLinkedPlan(ids, athlete, [trainingDay(DATE, EXERCISE)]);

  for (const row of rows) {
    await enroll(ids, planId, athlete, row);
  }

  return { athlete, planId };
};

const readInBothOrders = async (rows: EnrollmentForm[]) => {
  const { athlete: inOrder } = await createAthleteWith(rows);
  const inOrderAnswer = await readProgram(inOrder, DATE);

  await cleanupBillingFixtures(ids);

  const { athlete: reversed } = await createAthleteWith([...rows].reverse());

  return { athlete: inOrder, answers: [inOrderAnswer, await readProgram(reversed, DATE)] };
};

afterEach(async () => {
  await cleanupBillingFixtures(ids);
});

describe("the enrollment that decides for a plan, the live one or else the one removed last", () => {
  it("closes the program when the coach removed the athlete and he bought it and stopped paying", async () => {
    const { athlete, answers } = await readInBothOrders([FIRST, { ...AGAIN, ...CLOSED }]);
    const text = textDay(athlete, DATE);

    expect(answers).toEqual([text, text]);
  });

  it("takes the program away when a bought one is removed after a free one", async () => {
    const { answers } = await readInBothOrders([FIRST, { ...REMOVED_AGAIN, ...OPEN }]);

    expect(answers).toEqual([NO_PROGRAM, NO_PROGRAM]);
  });

  it.each<[name: string, newest: EnrollmentForm]>([
    ["he was added again by the coach", AGAIN],
    ["he bought it again", { ...AGAIN, ...OPEN }],
    ["he was added again by the coach and removed", REMOVED_AGAIN],
  ])("serves the day after a closed one was removed and %s", async (_name, newest) => {
    const { athlete, answers } = await readInBothOrders([{ ...FIRST, ...CLOSED }, newest]);
    const day = servedTraining(athlete, DATE, EXERCISE);

    expect(answers).toEqual([day, day]);
  });

  it("is the live one when a removed one was created at the same moment", async () => {
    const { athlete, answers } = await readInBothOrders([
      { ...AGAIN, ...removedAt(LATEST) },
      { ...AGAIN, ...CLOSED },
    ]);
    const text = textDay(athlete, DATE);

    expect(answers).toEqual([text, text]);
  });

  it.each<[name: string, rows: EnrollmentForm[], expected: (athlete: ProgramAthlete) => unknown]>([
    [
      "is the live one when a removed one was created after it",
      [CLOSED, { ...REMOVED_AGAIN, ...OPEN }],
      (athlete) => textDay(athlete, DATE),
    ],
    [
      "is the one removed last of two created at the same moment",
      [FIRST, { ...FIRST, ...removedAt(LATEST), ...OPEN }],
      () => NO_PROGRAM,
    ],
    [
      "is the newer one when its boarding date is the earlier one",
      [
        { ...FIRST, boardedAt: LATEST },
        { ...REMOVED_AGAIN, ...OPEN, boardedAt: LONG_AGO },
      ],
      () => NO_PROGRAM,
    ],
    [
      "counts as removed when its status still says ACTIVE",
      [FIRST, { ...REMOVED_AGAIN, ...CLOSED, status: EnrollmentStatus.ACTIVE }],
      () => NO_PROGRAM,
    ],
  ])("%s", async (_name, rows, expected) => {
    const { athlete, answers } = await readInBothOrders(rows);
    const answer = expected(athlete);

    expect(answers).toEqual([answer, answer]);
  });
});

describe("a pause that ended", () => {
  it.each<[name: string, form: EnrollmentForm, expected: (athlete: ProgramAthlete) => unknown]>([
    ["the text of a closed program", CLOSED, (athlete) => textDay(athlete, DATE)],
    ["the day of an open one", OPEN, (athlete) => servedTraining(athlete, DATE, EXERCISE)],
  ])("gives %s", async (_name, form, expected) => {
    const { athlete, planId } = await createAthleteWith([{ ...PAUSED, ...form }]);

    await cleanupRaw.planEnrollment.updateMany({
      where: { planId, athleteId: athlete.userId },
      data: { status: EnrollmentStatus.ACTIVE, statusChangedAt: LATEST },
    });

    expect(await readProgram(athlete, DATE)).toEqual(expected(athlete));
  });
});

describe("a deleted plan", () => {
  it.each<[name: string, form: EnrollmentForm]>([
    ["an open subscription", OPEN],
    ["a closed subscription", CLOSED],
  ])("gives no program to an athlete who had %s for it", async (_name, form) => {
    const { athlete, planId } = await createAthleteWith([
      { ...removedAt(REMOVED_AGAIN_AT), ...form },
    ]);

    await deletePlan(planId);

    expect(await readProgram(athlete, DATE)).toEqual(NO_PROGRAM);
  });
});
