import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { prisma } from "../../db/client";
import {
  cleanupRaw,
  createTestAssignment,
  createTestCoach,
  createTestUser,
} from "../../test/helpers";

import { assignAthleteToCoach } from "./assignment-sync";

type Coach = Awaited<ReturnType<typeof createTestCoach>>;

const userIds: string[] = [];

let coach: Coach;
let otherCoach: Coach;

const track = <T extends { id: string }>(user: T): T => {
  userIds.push(user.id);

  return user;
};

const createCoach = async (): Promise<Coach> => {
  const created = await createTestCoach();

  track(created.user);

  return created;
};

const createAthlete = async () => track(await createTestUser());

const assign = (athleteId: string, coachUserId: string) =>
  prisma.$transaction((tx) => assignAthleteToCoach(tx, athleteId, coachUserId));

const listCoachIds = async (athleteId: string): Promise<string[]> => {
  const assignments = await cleanupRaw.coachAthleteAssignment.findMany({ where: { athleteId } });

  return assignments.map(({ coachId }) => coachId).sort();
};

beforeAll(async () => {
  coach = await createCoach();
  otherCoach = await createCoach();
});

afterAll(async () => {
  await cleanupRaw.user.deleteMany({ where: { id: { in: userIds } } });
});

describe("assignAthleteToCoach", () => {
  it("adds the coach and keeps the athlete's others", async () => {
    const athlete = await createAthlete();

    await createTestAssignment(otherCoach.profile.id, athlete.id);

    expect(await assign(athlete.id, coach.user.id)).toBe("assigned");
    expect(await listCoachIds(athlete.id)).toEqual(
      [coach.profile.id, otherCoach.profile.id].sort(),
    );
  });

  it("leaves one assignment when it is asked twice", async () => {
    const athlete = await createAthlete();

    await assign(athlete.id, coach.user.id);

    expect(await assign(athlete.id, coach.user.id)).toBe("assigned");
    expect(await listCoachIds(athlete.id)).toEqual([coach.profile.id]);
  });

  it("assigns nobody when the user never was a coach", async () => {
    const athlete = await createAthlete();
    const neverCoach = await createAthlete();

    expect(await assign(athlete.id, neverCoach.id)).toBe("no-coach-profile");
    expect(await listCoachIds(athlete.id)).toEqual([]);
  });

  it("assigns nobody when the coach was demoted", async () => {
    const athlete = await createAthlete();
    const demoted = await createCoach();

    await cleanupRaw.coachProfile.update({
      where: { id: demoted.profile.id },
      data: { deletedAt: new Date() },
    });

    expect(await assign(athlete.id, demoted.user.id)).toBe("no-coach-profile");
    expect(await listCoachIds(athlete.id)).toEqual([]);
  });
});
