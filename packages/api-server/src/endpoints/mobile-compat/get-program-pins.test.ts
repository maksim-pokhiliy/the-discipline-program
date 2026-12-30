import { afterEach, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import {
  ATHLETE_KINDS,
  contentlessDay,
  corruptDay,
  createLinkedPlan,
  createProgramAthlete,
  LATER,
  LONG_AGO,
  restDay,
  trainingDay,
} from "../../test/mobile-program-fixtures";
import {
  CORRUPT_ANSWER,
  DENIED_ANSWER,
  NO_PROGRAM_ANSWER,
  okAnswer,
  requestProgram,
  requestProgramByQuery,
  requestProgramWithoutToken,
  restBody,
  trainingBody,
} from "../../test/mobile-shim-stand";

const ids = createBillingFixtureIds();

const DATE = "2026-12-10";
const EXERCISE = "21-15-9 thrusters";
const UNMAPPED_LEVEL = 99;

const REORDERED_PROGRAM = {
  source: "coach-console",
  dayTrainings: [
    {
      blocks: [{ exercises: [EXERCISE], name: "WOD", color: "red" }],
      trainingNumber: 1,
      note: "unknown to the app",
    },
  ],
};

afterEach(async () => {
  await cleanupBillingFixtures(ids);
});

describe.each(ATHLETE_KINDS)(
  "the program answer for a %s athlete without an enrollment",
  (kind) => {
    it("carries a training day, its unknown keys dropped and its keys in the app's order", async () => {
      const athlete = await createProgramAthlete(ids, kind);

      await createLinkedPlan(ids, athlete, [
        { ...trainingDay(DATE, EXERCISE, { legacyRowId: 41 }), dailyProgram: REORDERED_PROGRAM },
      ]);

      expect(await requestProgram(athlete, DATE)).toEqual(
        okAnswer(trainingBody(athlete, 41, DATE, EXERCISE)),
      );
    });

    it("carries a rest day with a null program", async () => {
      const athlete = await createProgramAthlete(ids, kind);

      await createLinkedPlan(ids, athlete, [restDay(DATE, { legacyRowId: 43 })]);

      expect(await requestProgram(athlete, DATE)).toEqual(okAnswer(restBody(athlete, 43, DATE)));
    });

    it("is an empty 404 on a date without a day", async () => {
      const athlete = await createProgramAthlete(ids, kind);

      await createLinkedPlan(ids, athlete, [trainingDay("2026-12-11", EXERCISE)]);

      expect(await requestProgram(athlete, DATE)).toEqual(NO_PROGRAM_ANSWER);
    });

    it("is an empty 404 on a day without content", async () => {
      const athlete = await createProgramAthlete(ids, kind);

      await createLinkedPlan(ids, athlete, [contentlessDay(DATE)]);

      expect(await requestProgram(athlete, DATE)).toEqual(NO_PROGRAM_ANSWER);
    });

    it("is a 500 on a day with a corrupt program", async () => {
      const athlete = await createProgramAthlete(ids, kind);

      await createLinkedPlan(ids, athlete, [corruptDay(DATE)]);

      expect(await requestProgram(athlete, DATE)).toEqual(CORRUPT_ANSWER);
    });

    it("is an empty 404 for a foreign userId", async () => {
      const athlete = await createProgramAthlete(ids, kind);

      await createLinkedPlan(ids, athlete, [trainingDay(DATE, EXERCISE)]);

      expect(
        await requestProgramByQuery(athlete, {
          userId: String(athlete.identity.legacyUserId + 1),
          scheduledDate: DATE,
        }),
      ).toEqual(NO_PROGRAM_ANSWER);
    });

    it.each([
      ["the later publication, stored last", LONG_AGO, LATER, 51, 50],
      ["the higher row id of two equal publications, stored last", LATER, LATER, 50, 51],
    ])("carries %s of two days on one date", async (_case, first, second, firstId, secondId) => {
      const athlete = await createProgramAthlete(ids, kind);

      await createLinkedPlan(ids, athlete, [
        trainingDay(DATE, "loser", { publishedAt: first, legacyRowId: firstId }),
      ]);
      await createLinkedPlan(ids, athlete, [
        trainingDay(DATE, "winner", { publishedAt: second, legacyRowId: secondId }),
      ]);

      expect(await requestProgram(athlete, DATE)).toEqual(
        okAnswer(trainingBody(athlete, secondId, DATE, "winner")),
      );
    });

    it.each([
      ["the later publication, stored first", LATER, LONG_AGO, 50, 51],
      ["the higher row id of two equal publications, stored first", LATER, LATER, 51, 50],
    ])("carries %s of two days on one date", async (_case, first, second, firstId, secondId) => {
      const athlete = await createProgramAthlete(ids, kind);

      await createLinkedPlan(ids, athlete, [
        trainingDay(DATE, "winner", { publishedAt: first, legacyRowId: firstId }),
      ]);
      await createLinkedPlan(ids, athlete, [
        trainingDay(DATE, "loser", { publishedAt: second, legacyRowId: secondId }),
      ]);

      expect(await requestProgram(athlete, DATE)).toEqual(
        okAnswer(trainingBody(athlete, firstId, DATE, "winner")),
      );
    });
  },
);

describe("the program answer", () => {
  it.each([
    ["an impossible date", { scheduledDate: "2026-13-31" }],
    ["no date", {}],
  ])("is an empty 403 for %s", async (_case, query) => {
    const athlete = await createProgramAthlete(ids, "GENERAL");

    expect(
      await requestProgramByQuery(athlete, {
        userId: String(athlete.identity.legacyUserId),
        ...query,
      }),
    ).toEqual(DENIED_ANSWER);
  });

  it("is an empty 403 for a userId that is not a number", async () => {
    const athlete = await createProgramAthlete(ids, "GENERAL");

    expect(await requestProgramByQuery(athlete, { userId: "abc", scheduledDate: DATE })).toEqual(
      DENIED_ANSWER,
    );
  });

  it("is an empty 403 without a token", async () => {
    const athlete = await createProgramAthlete(ids, "GENERAL");

    expect(await requestProgramWithoutToken(athlete, DATE)).toEqual(DENIED_ANSWER);
  });

  it("is an empty 404 for a level outside the catalog that has no day", async () => {
    const athlete = await createProgramAthlete(ids, "GENERAL", { legacyLevelId: UNMAPPED_LEVEL });

    expect(await requestProgram(athlete, DATE)).toEqual(NO_PROGRAM_ANSWER);
  });
});
