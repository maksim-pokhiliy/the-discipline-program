import { ActionItemSeverity, ActionItemType, type User } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";
import { type UpdateUserData } from "@repo/contracts/iam/user";

import { prisma } from "../../db/client";
import { watchAllLogged } from "../../test/all-logged";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import {
  changedTo,
  changeUser,
  createAdminOf,
  createCoachOf,
  createWithoutPassword,
  inviteLinkTo,
  pictureOf,
  resetLinkTo,
  TIMED_OUT,
} from "../../test/changed-address";
import { type HeldTransaction, holdTransaction } from "../../test/concurrency";
import { cleanupRaw, createTestAssignment } from "../../test/helpers";
import { holdLinksOf, holdPerson, pause, startAndWait } from "../../test/lock-queue";
import { cleanupOrderFixtures, createResetLink, newEmail } from "../../test/order-fixtures";
import { mail } from "../../test/scripted-mail";

vi.mock("@repo/email", async (importOriginal) => {
  const { mailOver } = await import("../../test/scripted-mail");

  return mailOver(await importOriginal());
});
vi.mock("@repo/env/email", async () => (await import("../../test/scripted-mail")).mailEnv);

const DEADLOCK_TIMEOUT_MS = 1_000;
const NEVER_LET_GO_MS = 2_000;
const LONGER_THAN_THE_BUDGET_MS = 5_000;
const LINKS_OF_A_LONG_STATEMENT = 300;
const MORE_ASKS_THAN_CONNECTIONS = 20;
const HOUR_MS = 3_600_000;

const ids = createBillingFixtureIds();

beforeEach(() => {
  watchAllLogged();
  mail.reset();
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const holdInvitation = ({ id }: User, isUsed: boolean) =>
  holdTransaction(
    (tx) => tx.$executeRaw`
      SELECT 1 FROM app_user_invite_tokens
      WHERE "userId" = ${id} AND ("consumedAt" IS NOT NULL) = ${isUsed} FOR UPDATE
    `,
  );

const holdReset = ({ id }: User, isUsed: boolean) =>
  holdTransaction(
    (tx) => tx.$executeRaw`
      SELECT 1 FROM app_password_reset_tokens
      WHERE "userId" = ${id} AND ("consumedAt" IS NOT NULL) = ${isUsed} FOR UPDATE
    `,
  );

const holdActionItem = ({ id }: User) =>
  holdTransaction(
    (tx) => tx.$executeRaw`
      SELECT 1 FROM app_coach_action_items WHERE "athleteId" = ${id} FOR UPDATE
    `,
  );

const holdAssignment = ({ id }: User) =>
  holdTransaction(
    (tx) => tx.$executeRaw`
      SELECT 1 FROM app_coach_athlete_assignments WHERE "athleteId" = ${id} FOR UPDATE
    `,
  );

const createPersonWithEverything = async (): Promise<User> => {
  const person = await createWithoutPassword(ids);
  const { coachId } = await createCoachOf(ids);
  const usedReset = await createResetLink(person.id, new Date(Date.now() - 2 * HOUR_MS));

  await cleanupRaw.passwordResetToken.update({
    where: { id: usedReset.id },
    data: { consumedAt: new Date(Date.now() - HOUR_MS) },
  });
  await resetLinkTo(person.id);
  await inviteLinkTo(person.id, "used");
  await inviteLinkTo(person.id, "live");
  await createTestAssignment(coachId, person.id);
  await cleanupRaw.coachActionItem.create({
    data: {
      coachId,
      athleteId: person.id,
      type: ActionItemType.HEALTH_REPORT,
      severity: ActionItemSeverity.INFO,
      message: "Synthetic item",
    },
  });

  return person;
};

const readEverythingOf = async (person: User) => ({
  ...(await pictureOf(person.id)),
  actionItems: await cleanupRaw.coachActionItem.findMany({ where: { athleteId: person.id } }),
});

type Turns = [
  name: string,
  holdFirst: (person: User) => Promise<HeldTransaction>,
  holdSecond: (person: User) => Promise<HeldTransaction>,
  rest: UpdateUserData,
];

const TURNS: Turns[] = [
  [
    "a live invitation, a live reset",
    (person) => holdInvitation(person, false),
    (person) => holdReset(person, false),
    {},
  ],
  [
    "a used-up reset, a used invitation",
    (person) => holdReset(person, true),
    (person) => holdInvitation(person, true),
    {},
  ],
  [
    "a live reset, a used invitation",
    (person) => holdReset(person, false),
    (person) => holdInvitation(person, true),
    {},
  ],
  ["with a role: an item, an assignment", holdActionItem, holdAssignment, { role: UserRole.COACH }],
];

const FIRST_LETS_GO_AFTER_MS = [320, 600];

const CASES = TURNS.flatMap(([name, holdFirst, holdSecond, rest]) =>
  FIRST_LETS_GO_AFTER_MS.map((heldMs) => ({ name, holdFirst, holdSecond, rest, heldMs })),
);

const changeBetween = async (
  [first, second]: [HeldTransaction, HeldTransaction],
  heldMs: number,
  operation: () => Promise<unknown>,
): Promise<{ outcome: unknown; tookMs: number }> => {
  const since = Date.now();

  try {
    const changing = await startAndWait(operation);

    await Promise.race([changing.settled, pause(heldMs)]);
    await first.commit();
    await Promise.race([changing.settled, pause(NEVER_LET_GO_MS)]);

    return {
      outcome: changing.isOver() ? await changing.end() : "still waiting",
      tookMs: Date.now() - since,
    };
  } finally {
    await first.commit();
    await second.commit();
  }
};

describe("a change of the address that waits for two holders one after another", () => {
  it.each(CASES)(
    "is 503 below the deadlock time and changes nothing: $name, the first for $heldMs ms",
    async ({ holdFirst, holdSecond, rest, heldMs }) => {
      const [admin, person] = [await createAdminOf(ids), await createPersonWithEverything()];
      const before = await readEverythingOf(person);
      const held: [HeldTransaction, HeldTransaction] = [
        await holdFirst(person),
        await holdSecond(person),
      ];
      const { outcome, tookMs } = await changeBetween(held, heldMs, () =>
        changeUser(admin.id, person.id, { email: newEmail(), ...rest }),
      );

      expect(outcome).toMatchObject(TIMED_OUT);
      expect(tookMs).toBeLessThan(DEADLOCK_TIMEOUT_MS);
      expect(await readEverythingOf(person)).toEqual(before);
      expect(mail.take()).toEqual([]);
    },
  );
});

const giveManyLiveLinks = async ({ id }: User): Promise<void> => {
  const rows = Array.from({ length: LINKS_OF_A_LONG_STATEMENT }, () => ({
    userId: id,
    tokenHash: `test-many-${crypto.randomUUID()}`,
    expiresAt: new Date(Date.now() + HOUR_MS),
  }));

  await cleanupRaw.userInviteToken.createMany({ data: rows });
  await cleanupRaw.passwordResetToken.createMany({ data: rows });
};

describe("a change of the address whose budget is spent", () => {
  it("is made when nobody is in the way of what is left to do", async () => {
    const [admin, person, to] = [
      await createAdminOf(ids),
      await createWithoutPassword(ids),
      newEmail(),
    ];

    await giveManyLiveLinks(person);

    const held = await holdLinksOf(person.id);

    vi.useFakeTimers({ toFake: ["Date", "performance", "hrtime"] });

    const changing = await startAndWait(() => changeUser(admin.id, person.id, { email: to }));

    vi.advanceTimersByTime(LONGER_THAN_THE_BUDGET_MS);
    await held.commit();

    expect(await changing.end()).toMatchObject(changedTo(to));
    expect((await pictureOf(person.id)).user.email).toBe(to);
  });
});

type Limits = { pid: number; lockTimeout: string; statementTimeout: string };

const askEveryConnection = async (seconds: number): Promise<Limits[]> => {
  const answers = await Promise.all(
    Array.from(
      { length: MORE_ASKS_THAN_CONNECTIONS },
      () => prisma.$queryRaw<Limits[]>`
        SELECT pg_backend_pid() AS pid,
          current_setting('lock_timeout') AS "lockTimeout",
          current_setting('statement_timeout') AS "statementTimeout"
        FROM pg_sleep(${seconds})
      `,
    ),
  );

  return [...new Map(answers.flat().map((limits) => [limits.pid, limits])).values()].sort(
    (one, other) => one.pid - other.pid,
  );
};

describe("the connections after a change of the address", () => {
  it.each([
    ["was granted", false],
    ["was refused", true],
  ])(
    "have their own limits, and a slow statement is not cut: the change %s",
    async (_name, isHeld) => {
      const [admin, person, to] = [
        await createAdminOf(ids),
        await createPersonWithEverything(),
        newEmail(),
      ];
      const before = await askEveryConnection(0.2);
      const held = isHeld ? await holdPerson(person.id) : null;
      const changing = await startAndWait(() => changeUser(admin.id, person.id, { email: to }));

      await Promise.race([changing.settled, pause(NEVER_LET_GO_MS)]);
      await held?.commit();

      expect(await changing.end()).toMatchObject(isHeld ? TIMED_OUT : changedTo(to));
      expect(await askEveryConnection(1)).toEqual(before);
    },
  );
});
