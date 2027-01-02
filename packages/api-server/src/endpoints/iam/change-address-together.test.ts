import { type User } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";
import { type UpdateUserData } from "@repo/contracts/iam/user";

import { type AllLogged, watchAllLogged } from "../../test/all-logged";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import {
  changeUser,
  createAdminOf,
  createCoachOf,
  createWithoutPassword,
  inviteLinkTo,
  pictureOf,
  resetLinkTo,
  TIMED_OUT,
} from "../../test/changed-address";
import { holdTransaction, outcomeOf } from "../../test/concurrency";
import {
  type HeadCoachSlot,
  releaseHeadCoachSlotAfter,
  takeHeadCoachSlot,
} from "../../test/head-coach-slot";
import { cleanupRaw, createTestAssignment } from "../../test/helpers";
import { cleanupOrderFixtures, createHolder, newEmail } from "../../test/order-fixtures";
import { mail } from "../../test/scripted-mail";

vi.mock("@repo/email", async (importOriginal) => {
  const { mailOver } = await import("../../test/scripted-mail");

  return mailOver(await importOriginal());
});
vi.mock("@repo/env/email", async () => (await import("../../test/scripted-mail")).mailEnv);

const ids = createBillingFixtureIds();

let logged: AllLogged;
let slot: HeadCoachSlot | undefined;

beforeAll(async () => {
  slot = await takeHeadCoachSlot();
});

beforeEach(() => {
  logged = watchAllLogged();
  mail.reset();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await takeHeadCoachSlot();
  await releaseHeadCoachSlotAfter(slot, () => cleanupOrderFixtures(ids));
});

describe("an address changed with the rest of a person", () => {
  it("is written together with the name, the timezone and the coaches", async () => {
    const [admin, person, to] = [await createAdminOf(ids), await createHolder(ids), newEmail()];
    const [first, second] = [await createCoachOf(ids), await createCoachOf(ids)];

    await createTestAssignment(first.coachId, person.id);

    const answer = await changeUser(admin.id, person.id, {
      email: to,
      name: "Another Name",
      timezone: "Europe/Kyiv",
      coachIds: [second.coachId],
    });

    expect(answer).toMatchObject({ email: to, name: "Another Name", letter: "SENT" });
    expect(await pictureOf(person.id)).toMatchObject({
      user: { email: to, name: "Another Name", timezone: "Europe/Kyiv" },
      coachIds: [second.coachId],
    });
  });

  it("is written together with a role, and the person gets what the role needs", async () => {
    const [admin, person, to] = [
      await createAdminOf(ids),
      await createWithoutPassword(ids),
      newEmail(),
    ];
    const { coachId } = await createCoachOf(ids);

    await createTestAssignment(coachId, person.id);

    expect(
      await changeUser(admin.id, person.id, { email: to, role: UserRole.COACH }),
    ).toMatchObject({ email: to, role: UserRole.COACH, letter: "SENT" });

    const after = await pictureOf(person.id);

    expect(after).toMatchObject({
      user: { email: to, role: "COACH" },
      coachIds: [],
      coachProfile: { deletedAt: null },
    });
    expect(after.user.tokenVersion).toBeGreaterThan(person.tokenVersion);
  });

  it("is written together with the demotion of another admin", async () => {
    const [admin, other, to] = [await createAdminOf(ids), await createAdminOf(ids), newEmail()];

    expect(
      await changeUser(admin.id, other.id, { email: to, role: UserRole.ATHLETE }),
    ).toMatchObject({ email: to, role: UserRole.ATHLETE, letter: "SENT" });
    expect(await pictureOf(other.id)).toMatchObject({
      user: { email: to, role: "ATHLETE" },
      hasAthleteProfile: true,
    });
  });
});

type Refusal = [
  name: string,
  refusal: { statusCode: number; message: string },
  person: () => Promise<User>,
  rest: () => Promise<UpdateUserData>,
];

const REFUSED: Refusal[] = [
  [
    "a second head coach",
    { statusCode: 409, message: "A HEAD_COACH already exists" },
    () => createHolder(ids),
    async () => {
      await createHolder(ids, { role: "HEAD_COACH" });

      return { role: UserRole.HEAD_COACH };
    },
  ],
  [
    "a coach who does not exist",
    { statusCode: 404, message: "Coach not found" },
    () => createWithoutPassword(ids),
    async () => ({ coachIds: ["cjld2cjxh0000qzrmn831i7rn"] }),
  ],
  [
    "coaches of somebody who is no athlete",
    { statusCode: 400, message: "coach assignments are valid only for ATHLETE role" },
    () => createWithoutPassword(ids),
    async () => ({
      role: UserRole.COACH,
      coachIds: [(await createCoachOf(ids)).coachId],
    }),
  ],
];

describe("an address asked for with a refused role or coach", () => {
  it.each(REFUSED)(
    "stays, with the links and the sessions: %s",
    async (_name, refusal, createPerson, restOf) => {
      const [admin, person] = [await createAdminOf(ids), await createPerson()];

      await inviteLinkTo(person.id, "live", admin.id);
      await resetLinkTo(person.id);

      const before = await pictureOf(person.id);
      const rest = await restOf();

      expect(
        await outcomeOf(changeUser(admin.id, person.id, { email: newEmail(), ...rest })),
      ).toMatchObject({ kind: "refused", ...refusal });
      expect(await pictureOf(person.id)).toEqual(before);
      expect(mail.take()).toEqual([]);
      expect(logged.lines).toEqual([]);

      await takeHeadCoachSlot();
    },
  );

  it("stays when an admin takes his own role away", async () => {
    const admin = await createAdminOf(ids);
    const before = await pictureOf(admin.id);

    expect(
      await outcomeOf(
        changeUser(admin.id, admin.id, { email: newEmail(), role: UserRole.ATHLETE }),
      ),
    ).toMatchObject({
      kind: "refused",
      statusCode: 403,
      message: "Cannot demote yourself from admin",
    });
    expect(await pictureOf(admin.id)).toEqual(before);
  });
});

describe("an address already moved when a later step fails", () => {
  it("goes back with the links, the sessions, the name and the coaches", async () => {
    const [admin, person] = [await createAdminOf(ids), await createWithoutPassword(ids)];
    const [first, second] = [await createCoachOf(ids), await createCoachOf(ids)];

    await createTestAssignment(first.coachId, person.id);
    await inviteLinkTo(person.id, "live", admin.id);
    await inviteLinkTo(person.id, "used");
    await resetLinkTo(person.id);

    const before = await pictureOf(person.id);
    const held = await holdTransaction(
      (tx) =>
        tx.$executeRaw`SELECT 1 FROM app_coach_athlete_assignments WHERE "athleteId" = ${person.id} FOR UPDATE`,
    );

    try {
      expect(
        await outcomeOf(
          changeUser(admin.id, person.id, {
            email: newEmail(),
            name: "Another Name",
            coachIds: [second.coachId],
          }),
        ),
      ).toMatchObject(TIMED_OUT);
    } finally {
      await held.commit();
    }

    expect(await pictureOf(person.id)).toEqual(before);
    expect(mail.take()).toEqual([]);
    expect(logged.lines).toEqual([]);
    expect(await cleanupRaw.userInviteToken.count({ where: { userId: person.id } })).toBe(2);
  });
});
