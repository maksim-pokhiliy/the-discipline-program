import { afterEach, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import {
  type AthleteKind,
  ATHLETE_KINDS,
  closedSubscription,
  contentlessDay,
  corruptDay,
  createLinkedPlan,
  createProgramAthlete,
  enroll,
  type ProgramAthlete,
  restDay,
  trainingDay,
} from "../../test/mobile-program-fixtures";
import {
  DENIED_ANSWER,
  errorAnswer,
  NO_PROGRAM_ANSWER,
  okAnswer,
  requestProgram,
  requestProgramByQuery,
  textBody,
} from "../../test/mobile-shim-stand";

const ids = createBillingFixtureIds();

const TRAINING_DATE = "2026-12-10";
const REST_DATE = "2026-12-11";
const CONTENTLESS_DATE = "2026-12-12";
const CORRUPT_DATE = "2026-12-13";
const UNMAPPED_LEVEL = 99;

const DAYS = [
  trainingDay(TRAINING_DATE, "paid thrusters"),
  restDay(REST_DATE),
  contentlessDay(CONTENTLESS_DATE),
  corruptDay(CORRUPT_DATE),
];

const DATES = [
  ["a training day", TRAINING_DATE],
  ["a rest day", REST_DATE],
  ["a day without content", CONTENTLESS_DATE],
  ["a corrupt day", CORRUPT_DATE],
  ["a day that was never published", "2026-12-14"],
  ["the far past", "1970-01-01"],
  ["the far future", "9999-12-31"],
  ["the first year", "0001-01-01"],
] as const;

const createClosedAthlete = async (
  kind: AthleteKind,
  options: { legacyLevelId?: number } = {},
): Promise<ProgramAthlete> => {
  const athlete = await createProgramAthlete(ids, kind, options);
  const planId = await createLinkedPlan(ids, athlete, DAYS);

  await enroll(ids, planId, athlete, { subscription: closedSubscription(new Date()) });

  return athlete;
};

afterEach(async () => {
  await cleanupBillingFixtures(ids);
});

describe.each(ATHLETE_KINDS)("the program answer for a closed %s athlete", (kind) => {
  it.each(DATES)("is the text day on %s", async (_case, date) => {
    const athlete = await createClosedAthlete(kind);

    expect(await requestProgram(athlete, date)).toEqual(okAnswer(textBody(athlete, date)));
  });

  it("is the same text day on a second read of the date", async () => {
    const athlete = await createClosedAthlete(kind);
    const answers = [
      await requestProgram(athlete, TRAINING_DATE),
      await requestProgram(athlete, TRAINING_DATE),
    ];
    const expected = okAnswer(textBody(athlete, TRAINING_DATE));

    expect(answers).toEqual([expected, expected]);
  });

  it("is an empty 404 for a foreign userId", async () => {
    const athlete = await createClosedAthlete(kind);

    expect(
      await requestProgramByQuery(athlete, {
        userId: String(athlete.identity.legacyUserId + 1),
        scheduledDate: TRAINING_DATE,
      }),
    ).toEqual(NO_PROGRAM_ANSWER);
  });

  it("is an empty 403 for an impossible date", async () => {
    const athlete = await createClosedAthlete(kind);

    expect(
      await requestProgramByQuery(athlete, {
        userId: String(athlete.identity.legacyUserId),
        scheduledDate: "2026-13-31",
      }),
    ).toEqual(DENIED_ANSWER);
  });
});

describe("the program answer for a closed athlete of a level outside the catalog", () => {
  it("is the 500 of a stored day, also on a date without a day", async () => {
    const athlete = await createClosedAthlete("GENERAL", { legacyLevelId: UNMAPPED_LEVEL });

    expect(await requestProgram(athlete, "2026-12-14")).toEqual(
      errorAnswer("Legacy training level id is not mapped"),
    );
  });
});
