import { afterEach, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import {
  ATHLETE_KINDS,
  contentlessDay,
  corruptDay,
  createLinkedPlan,
  createProgramAthlete,
  deletePlan,
  enroll,
  type EnrollmentForm,
  PAUSED,
  REMOVED,
  restDay,
  trainingDay,
} from "../../test/mobile-program-fixtures";
import {
  CORRUPT_ANSWER,
  NO_PROGRAM_ANSWER,
  okAnswer,
  requestProgram,
  restBody,
  trainingBody,
} from "../../test/mobile-shim-stand";

const ids = createBillingFixtureIds();

const TRAINING_DATE = "2026-12-10";
const REST_DATE = "2026-12-11";
const CONTENTLESS_DATE = "2026-12-12";
const CORRUPT_DATE = "2026-12-13";
const EMPTY_DATE = "2026-12-14";
const PAST_DATE = "2020-01-01";
const FUTURE_DATE = "2099-12-31";

const DAYS = [
  trainingDay(TRAINING_DATE, "row 500 m", { legacyRowId: 61 }),
  restDay(REST_DATE, { legacyRowId: 62 }),
  contentlessDay(CONTENTLESS_DATE, { legacyRowId: 63 }),
  corruptDay(CORRUPT_DATE, { legacyRowId: 64 }),
  trainingDay(PAST_DATE, "back squat", { legacyRowId: 65 }),
  trainingDay(FUTURE_DATE, "deadlift", { legacyRowId: 66 }),
];

const UNGATED_ENROLLMENTS: [name: string, form: EnrollmentForm | null][] = [
  ["no enrollment", null],
  ["an active enrollment", {}],
  ["a paused enrollment", PAUSED],
  ["a removed enrollment", REMOVED],
];

const CASES = ATHLETE_KINDS.flatMap((kind) =>
  UNGATED_ENROLLMENTS.map(([name, form]) => [kind, name, form] as const),
);

afterEach(async () => {
  await cleanupBillingFixtures(ids);
});

describe("the program answer for an athlete without a subscription", () => {
  it.each(CASES)(
    "hangs on the published day alone, on every date, for a %s athlete with %s",
    async (kind, _name, form) => {
      const athlete = await createProgramAthlete(ids, kind);
      const planId = await createLinkedPlan(ids, athlete, DAYS);

      if (form) {
        await enroll(ids, planId, athlete, form);
      }

      expect({
        training: await requestProgram(athlete, TRAINING_DATE),
        rest: await requestProgram(athlete, REST_DATE),
        contentless: await requestProgram(athlete, CONTENTLESS_DATE),
        corrupt: await requestProgram(athlete, CORRUPT_DATE),
        empty: await requestProgram(athlete, EMPTY_DATE),
        past: await requestProgram(athlete, PAST_DATE),
        future: await requestProgram(athlete, FUTURE_DATE),
      }).toEqual({
        training: okAnswer(trainingBody(athlete, 61, TRAINING_DATE, "row 500 m")),
        rest: okAnswer(restBody(athlete, 62, REST_DATE)),
        contentless: NO_PROGRAM_ANSWER,
        corrupt: CORRUPT_ANSWER,
        empty: NO_PROGRAM_ANSWER,
        past: okAnswer(trainingBody(athlete, 65, PAST_DATE, "back squat")),
        future: okAnswer(trainingBody(athlete, 66, FUTURE_DATE, "deadlift")),
      });
    },
  );

  it.each(ATHLETE_KINDS)(
    "still carries the day of a deleted plan to a %s athlete",
    async (kind) => {
      const athlete = await createProgramAthlete(ids, kind);
      const planId = await createLinkedPlan(ids, athlete, DAYS);

      await enroll(ids, planId, athlete, REMOVED);
      await deletePlan(planId);

      expect(await requestProgram(athlete, TRAINING_DATE)).toEqual(
        okAnswer(trainingBody(athlete, 61, TRAINING_DATE, "row 500 m")),
      );
    },
  );
});
