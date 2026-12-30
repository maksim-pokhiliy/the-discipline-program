import { EnrollmentStatus, type Prisma } from "@prisma/client";
import { afterEach, describe, expect, it } from "vitest";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import {
  closedSubscription,
  createLinkedPlan,
  createProgramAthlete,
  enroll,
  type EnrollmentForm,
  LATER,
  LATEST,
  LONG_AGO,
  NOW,
  openSubscription,
  type ProgramAthlete,
} from "../../test/mobile-program-fixtures";

import { resolveProgramAccess } from "./program-access";

const ids = createBillingFixtureIds();

const CLOSED: EnrollmentForm = { subscription: closedSubscription() };
const OPEN: EnrollmentForm = { subscription: openSubscription() };
const REMOVED_FIRST: EnrollmentForm = {
  status: EnrollmentStatus.REMOVED,
  createdAt: LONG_AGO,
  deletedAt: LATER,
};

const linkOf = ({ identity }: ProgramAthlete): Prisma.MobilePublishLinkWhereInput => ({
  channel: "INDIVIDUAL",
  legacyUserId: identity.legacyUserId,
});

const resolveFor = async (rows: EnrollmentForm[]) => {
  const athlete = await createProgramAthlete(ids, "INDIVIDUAL");
  const planId = await createLinkedPlan(ids, athlete);

  for (const row of rows) {
    await enroll(ids, planId, athlete, row);
  }

  return { planId, access: await resolveProgramAccess(athlete.userId, linkOf(athlete), NOW) };
};

afterEach(async () => {
  await cleanupBillingFixtures(ids);
});

describe("the enrollment that decides for a plan", () => {
  it.each<[name: string, older: EnrollmentForm, newest: EnrollmentForm, isClosed: boolean]>([
    [
      "the closed one bought after a removed one",
      REMOVED_FIRST,
      { ...CLOSED, createdAt: LATEST },
      true,
    ],
    [
      "the bought and removed one after a removed one of the coach",
      REMOVED_FIRST,
      { ...OPEN, status: EnrollmentStatus.REMOVED, createdAt: LATEST, deletedAt: NOW },
      false,
    ],
    [
      "the live one of two created at one moment",
      { ...REMOVED_FIRST, createdAt: LATEST, deletedAt: LATEST },
      { ...CLOSED, createdAt: LATEST },
      true,
    ],
  ])("is %s, in both orders of the rows", async (_name, older, newest, isClosed) => {
    const inOrder = await resolveFor([older, newest]);
    const reversed = await resolveFor([newest, older]);

    expect(inOrder.access).toEqual({ withheldPlanIds: [inOrder.planId], isClosed });
    expect(reversed.access).toEqual({ withheldPlanIds: [reversed.planId], isClosed });
  });
});
