import { type Prisma, type TrainingPlan, type Week } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "../../../db/client";
import { cleanupRaw, createTestPlan } from "../../../test/helpers";
import { assertDaysDeepEqual, readDaysForWeek } from "../_shared/clone-assert";
import { buildRichSubtree, cleanupRichSubtree } from "../_shared/clone-fixture";
import {
  type CloneSuiteContext,
  setupCloneSuite,
  teardownCloneSuite,
} from "../_shared/clone-suite-setup";

import { copyPlanForAthlete } from "./copy-plan";

const MAX_NAME_LENGTH = 200;
const COPY_TIMEOUT_MS = 20_000;
const COPY_NAME = "Strength base · Test Athlete";
const MONDAY = "2026-01-05";
const WEEK_LATER = "2026-01-12";
const THREE_WEEKS_LATER = "2026-01-26";

const dateOf = (day: string): Date => new Date(`${day}T00:00:00.000Z`);

const listWeeks = (planId: string): Promise<Week[]> =>
  cleanupRaw.week.findMany({ where: { planId }, orderBy: { startDate: "asc" } });

const readPlan = (id: string): Promise<TrainingPlan> =>
  cleanupRaw.trainingPlan.findUniqueOrThrow({ where: { id } });

const WEDNESDAY = "2027-06-09";
const MONDAYS_FROM_BOARDING = ["2027-06-07", "2027-06-14", "2027-06-28"].map(dateOf);

describe("copyPlanForAthlete", () => {
  const planIds: string[] = [];
  let ctx: CloneSuiteContext | undefined;

  const ownerContext = (): CloneSuiteContext => {
    if (ctx === undefined) {
      throw new Error("the clone suite is not set up");
    }

    return ctx;
  };

  const createSource = async (
    overrides: Partial<Prisma.TrainingPlanUncheckedCreateInput> = {},
  ): Promise<TrainingPlan> => {
    const source = await createTestPlan(ownerContext().owner.user.id, {
      status: "ACTIVE",
      ...overrides,
    });

    planIds.push(source.id);

    return source;
  };

  const copy = async (sourcePlanId: string, boardedOn: string, name = COPY_NAME) => {
    const { planId } = await prisma.$transaction(
      (tx) => copyPlanForAthlete(tx, { sourcePlanId, name, boardedOn: dateOf(boardedOn) }),
      { timeout: COPY_TIMEOUT_MS },
    );

    planIds.push(planId);

    return planId;
  };

  beforeAll(async () => {
    ctx = await setupCloneSuite();
  });

  afterAll(async () => {
    const weeks = await cleanupRaw.week.findMany({ where: { planId: { in: planIds } } });

    for (const { id } of weeks) {
      await cleanupRichSubtree(id);
    }

    await cleanupRaw.trainingPlan.deleteMany({ where: { id: { in: planIds } } });
    await teardownCloneSuite(ctx);
  });

  it.each([
    ["a Wednesday", WEDNESDAY],
    ["a Sunday", "2027-06-13"],
    ["a Monday", "2027-06-07"],
  ])("puts the first week on the Monday of %s and keeps the gaps", async (_name, boardedOn) => {
    const source = await createSource();

    for (const startDate of [THREE_WEEKS_LATER, MONDAY, WEEK_LATER]) {
      await cleanupRaw.week.create({ data: { planId: source.id, startDate: dateOf(startDate) } });
    }

    const weeks = await listWeeks(await copy(source.id, boardedOn));

    expect(weeks.map(({ startDate }) => startDate)).toEqual(MONDAYS_FROM_BOARDING);
  });

  it("holds everything the coach wrote in the source", async () => {
    const source = await createSource();
    const { weekId } = await buildRichSubtree(source.id, dateOf(MONDAY), ownerContext().catalog);

    const [week, ...others] = await listWeeks(await copy(source.id, WEDNESDAY));

    expect(others).toEqual([]);
    expect(week?.notes).toEqual(["week note"]);
    assertDaysDeepEqual(await readDaysForWeek(weekId), await readDaysForWeek(week?.id ?? ""));
  });

  it("leaves the source as it was", async () => {
    const source = await createSource();
    const { weekId } = await buildRichSubtree(source.id, dateOf(MONDAY), ownerContext().catalog);
    const readSource = async () => ({
      plan: await readPlan(source.id),
      weeks: await listWeeks(source.id),
      days: await readDaysForWeek(weekId),
    });
    const before = await readSource();

    await copy(source.id, WEDNESDAY);

    expect(await readSource()).toEqual(before);
  });

  it("is an active plan of the same creator with the same description", async () => {
    const source = await createSource({ status: "ARCHIVED", description: "Four days a week" });

    expect(await readPlan(await copy(source.id, WEDNESDAY))).toMatchObject({
      name: COPY_NAME,
      status: "ACTIVE",
      creatorId: source.creatorId,
      description: "Four days a week",
      deletedAt: null,
    });
  });

  it("cuts a name to what a plan's name may hold", async () => {
    const source = await createSource();
    const fitting = "n".repeat(MAX_NAME_LENGTH);

    const copied = await readPlan(await copy(source.id, WEDNESDAY, `${fitting} and the rest`));

    expect(copied.name).toBe(fitting);
  });

  it("has no weeks when the source has none", async () => {
    const source = await createSource();
    const planId = await copy(source.id, WEDNESDAY);

    expect(planId).not.toBe(source.id);
    expect(await listWeeks(planId)).toEqual([]);
  });
});
