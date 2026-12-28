import { EnrollmentStatus } from "@prisma/client";
import { afterAll, describe, expect, it } from "vitest";

import { prisma } from "../../../db/client";

import { createEnrollmentStand, STATUS_SINCE } from "./__fixtures__/enrollment-stand";
import { findPersonalCopy } from "./board-athlete";

const OLDER = new Date("2026-03-01T08:00:00.000Z");
const NEWER = new Date("2026-04-01T08:00:00.000Z");
const REMOVED = { status: EnrollmentStatus.REMOVED, deletedAt: STATUS_SINCE };

const stand = createEnrollmentStand();

afterAll(async () => {
  await stand.cleanup();
});

const find = (athleteId: string, sourcePlanId: string): Promise<{ planId: string } | null> =>
  prisma.$transaction((tx) => findPersonalCopy(tx, { athleteId, sourcePlanId }));

const prepare = async () => ({
  source: await stand.createPlan(),
  athlete: await stand.createAthlete(),
});

describe("findPersonalCopy", () => {
  it.each([
    ["a live enrollment", {}],
    ["a removed enrollment", REMOVED],
  ])("finds his copy through %s", async (_name, enrollment) => {
    const { source, athlete } = await prepare();
    const copy = await stand.createPlan();

    await stand.enroll(copy, athlete, { copiedFromPlanId: source.id, ...enrollment });

    expect(await find(athlete.id, source.id)).toMatchObject({ planId: copy.id });
  });

  it("finds an archived copy", async () => {
    const { source, athlete } = await prepare();
    const copy = await stand.createPlan({ status: "ARCHIVED" });

    await stand.enroll(copy, athlete, { copiedFromPlanId: source.id });

    expect(await find(athlete.id, source.id)).toMatchObject({ planId: copy.id });
  });

  it("finds the newest of two copies", async () => {
    const { source, athlete } = await prepare();
    const newer = await stand.createPlan({ createdAt: NEWER });
    const older = await stand.createPlan({ createdAt: OLDER });

    await stand.enroll(newer, athlete, { copiedFromPlanId: source.id });
    await stand.enroll(older, athlete, { copiedFromPlanId: source.id });

    expect(await find(athlete.id, source.id)).toMatchObject({ planId: newer.id });
  });

  it("passes over a newer copy that was deleted", async () => {
    const { source, athlete } = await prepare();
    const kept = await stand.createPlan({ createdAt: OLDER });
    const deleted = await stand.createPlan({ createdAt: NEWER, deletedAt: STATUS_SINCE });

    await stand.enroll(kept, athlete, { copiedFromPlanId: source.id });
    await stand.enroll(deleted, athlete, { copiedFromPlanId: source.id, ...REMOVED });

    expect(await find(athlete.id, source.id)).toMatchObject({ planId: kept.id });
  });

  it("finds nothing when his only copy was deleted", async () => {
    const { source, athlete } = await prepare();
    const deleted = await stand.createPlan({ deletedAt: STATUS_SINCE });

    await stand.enroll(deleted, athlete, { copiedFromPlanId: source.id, ...REMOVED });

    expect(await find(athlete.id, source.id)).toBeNull();
  });

  it("does not find the copy of another athlete", async () => {
    const { source, athlete } = await prepare();
    const other = await stand.createAthlete();
    const copyOfOther = await stand.createPlan();

    await stand.enroll(copyOfOther, other, { copiedFromPlanId: source.id });

    expect(await find(athlete.id, source.id)).toBeNull();
  });
});
