import { afterEach, describe, expect, it, vi } from "vitest";

import { prisma } from "../../db/client";
import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { lostConnection } from "../../test/lost-connection";
import {
  closedSubscription,
  createLinkedPlan,
  createProgramAthlete,
  enroll,
  type EnrollmentForm,
  openSubscription,
  type ProgramAthlete,
  trainingDay,
} from "../../test/mobile-program-fixtures";
import { requestProgram } from "../../test/mobile-shim-stand";

const ids = createBillingFixtureIds();

const DATE = "2026-12-10";
const SERVER_ERROR = { status: 500 };

const ATHLETES: [name: string, enrollmentAt: (now: Date) => EnrollmentForm][] = [
  ["a closed athlete", (now) => ({ subscription: closedSubscription(now) })],
  ["an open athlete", (now) => ({ subscription: openSubscription(now) })],
  ["an athlete without a subscription", () => ({})],
];

const createAthleteWith = async (form: EnrollmentForm): Promise<ProgramAthlete> => {
  const athlete = await createProgramAthlete(ids, "GENERAL");
  const planId = await createLinkedPlan(ids, athlete, [trainingDay(DATE, "strict press")]);

  await enroll(ids, planId, athlete, form);

  return athlete;
};

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupBillingFixtures(ids);
});

describe("a program request that loses the database", () => {
  it.each(ATHLETES)("is a 500 for %s at the read of his enrollments", async (_name, formAt) => {
    const athlete = await createAthleteWith(formAt(new Date()));

    vi.spyOn(prisma.planEnrollment, "findMany").mockRejectedValue(lostConnection());

    expect(await requestProgram(athlete, DATE)).toMatchObject(SERVER_ERROR);
  });

  it.each(ATHLETES)("is a 500 for %s at the read of the day", async (_name, formAt) => {
    const athlete = await createAthleteWith(formAt(new Date()));

    vi.spyOn(prisma.mobilePublishedDay, "findFirst").mockRejectedValue(lostConnection());

    expect(await requestProgram(athlete, DATE)).toMatchObject(SERVER_ERROR);
  });
});
