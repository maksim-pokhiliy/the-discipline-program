import { type User } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";
import { type UpdateUserData } from "@repo/contracts/iam/user";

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
  TAKEN,
  TIMED_OUT,
} from "../../test/changed-address";
import { type HeldTransaction, holdTransaction, outcomeOf } from "../../test/concurrency";
import { cleanupRaw, createTestAssignment } from "../../test/helpers";
import {
  asAdminClient,
  holdAdminsLock,
  holdLinksOf,
  holdPerson,
  pause,
  startAndWait,
} from "../../test/lock-queue";
import { cleanupOrderFixtures, createHolder, newEmail } from "../../test/order-fixtures";
import { mail } from "../../test/scripted-mail";

vi.mock("@repo/email", async (importOriginal) => {
  const { mailOver } = await import("../../test/scripted-mail");

  return mailOver(await importOriginal());
});
vi.mock("@repo/env/email", async () => (await import("../../test/scripted-mail")).mailEnv);

const DEADLOCK_TIMEOUT_MS = 1_000;
const LONGER_THAN_DEADLOCK_MS = 1_100;

const ids = createBillingFixtureIds();

beforeEach(() => {
  watchAllLogged();
  mail.reset();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const holdInvitations = ({ id }: User) =>
  holdTransaction(
    (tx) => tx.$executeRaw`SELECT 1 FROM app_user_invite_tokens WHERE "userId" = ${id} FOR UPDATE`,
  );

const holdResets = ({ id }: User) =>
  holdTransaction(
    (tx) =>
      tx.$executeRaw`SELECT 1 FROM app_password_reset_tokens WHERE "userId" = ${id} FOR UPDATE`,
  );

const holdCoaches = ({ id }: User) =>
  holdTransaction(
    (tx) =>
      tx.$executeRaw`SELECT 1 FROM app_coach_athlete_assignments WHERE "athleteId" = ${id} FOR UPDATE`,
  );

const writeElsewhere = async (_person: User, to: string): Promise<HeldTransaction> => {
  const rival = await createHolder(ids);

  return holdTransaction((tx) => tx.user.update({ where: { id: rival.id }, data: { email: to } }));
};

type Held = [
  name: string,
  hold: (person: User, to: string) => Promise<HeldTransaction>,
  rest: UpdateUserData,
];

const HELD: Held[] = [
  ["the links of the account", ({ id }) => holdLinksOf(id), {}],
  ["an invitation that waits", holdInvitations, {}],
  ["a reset link that waits", holdResets, {}],
  ["the row of the person", ({ id }) => holdPerson(id), {}],
  ["the same address being written", writeElsewhere, {}],
  ["the coaches of the person", holdCoaches, { coachIds: [] }],
];

const createInvited = async (): Promise<User> => {
  const person = await createWithoutPassword(ids);

  await inviteLinkTo(person.id, "live");
  await resetLinkTo(person.id);
  await createTestAssignment((await createCoachOf(ids)).coachId, person.id);

  return person;
};

const changeBeside = async (
  held: HeldTransaction,
  operation: () => Promise<unknown>,
): Promise<{ outcome: unknown; tookMs: number }> => {
  const since = Date.now();

  try {
    const changing = await startAndWait(operation);

    await Promise.race([changing.settled, pause(DEADLOCK_TIMEOUT_MS * 3)]);

    return {
      outcome: changing.isOver() ? await changing.end() : "still waiting",
      tookMs: Date.now() - since,
    };
  } finally {
    await held.commit();
  }
};

describe("a change of the address that has to wait too long", () => {
  it.each(HELD)(
    "is 503 below the deadlock time and writes nothing: %s",
    async (_name, hold, rest) => {
      const [admin, person, to] = [await createAdminOf(ids), await createInvited(), newEmail()];
      const before = await pictureOf(person.id);
      const held = await hold(person, to);
      const { outcome, tookMs } = await changeBeside(held, () =>
        changeUser(admin.id, person.id, { email: to, ...rest }),
      );

      expect(outcome).toMatchObject(TIMED_OUT);
      expect(tookMs).toBeLessThan(DEADLOCK_TIMEOUT_MS);
      expect(await pictureOf(person.id)).toEqual(before);
      expect(mail.take()).toEqual([]);
    },
  );

  it("is 503 as well when the lock of the admins is held", async () => {
    const [admin, other] = [await createAdminOf(ids), await createAdminOf(ids)];
    const before = await pictureOf(other.id);
    const { outcome, tookMs } = await changeBeside(await holdAdminsLock(), () =>
      changeUser(admin.id, other.id, { email: newEmail(), role: UserRole.ATHLETE }),
    );

    expect(outcome).toMatchObject(TIMED_OUT);
    expect(tookMs).toBeLessThan(DEADLOCK_TIMEOUT_MS);
    expect(await pictureOf(other.id)).toEqual(before);
  });

  it("counts every wait against one budget", async () => {
    const [admin, person] = [await createAdminOf(ids), await createInvited()];
    const [links, row] = [await holdLinksOf(person.id), await holdPerson(person.id)];
    const since = Date.now();
    const changing = await startAndWait(() =>
      changeUser(admin.id, person.id, { email: newEmail() }),
    );

    await pause(500);
    await links.commit();
    await Promise.race([changing.settled, pause(DEADLOCK_TIMEOUT_MS * 2)]);

    const tookMs = Date.now() - since;

    await row.commit();

    expect(await changing.end()).toMatchObject(TIMED_OUT);
    expect(tookMs).toBeLessThan(DEADLOCK_TIMEOUT_MS);
  });

  it("is made by the repeat of the admin's client once nobody is in the way", async () => {
    const [admin, person, to] = [await createAdminOf(ids), await createInvited(), newEmail()];
    const held = await holdPerson(person.id);
    const changing = await startAndWait(() =>
      asAdminClient(() => changeUser(admin.id, person.id, { email: to })),
    );

    await pause(LONGER_THAN_DEADLOCK_MS);
    await held.commit();

    expect(await changing.end()).toMatchObject(changedTo(to));
    expect(mail.takeOne().to).toEqual({ email: to });
  });

  it("ends in 409 at the field when the address was written by the one it waited for", async () => {
    const [admin, person, to] = [await createAdminOf(ids), await createInvited(), newEmail()];
    const before = await pictureOf(person.id);
    const held = await writeElsewhere(person, to);
    const first = await startAndWait(() => changeUser(admin.id, person.id, { email: to }));

    await Promise.race([first.settled, pause(LONGER_THAN_DEADLOCK_MS)]);
    await held.commit();

    expect(await first.end()).toMatchObject(TIMED_OUT);
    expect(await outcomeOf(changeUser(admin.id, person.id, { email: to }))).toMatchObject(TAKEN);
    expect(await pictureOf(person.id)).toEqual(before);
  });
});

describe("the order in which a change takes its locks", () => {
  const areLinksFree = async ({ id }: User): Promise<boolean | undefined> => {
    const [row] = await cleanupRaw.$queryRaw<{ isFree: boolean }[]>`
      SELECT pg_try_advisory_xact_lock(hashtext(${`resend:${id}`})) AS "isFree"
    `;

    return row?.isFree;
  };

  it("is the admins' lock before the links, and the links before the person", async () => {
    const [admin, other] = [await createAdminOf(ids), await createAdminOf(ids)];
    const to = newEmail();
    const [admins, row] = [await holdAdminsLock(), await holdPerson(other.id)];
    const changing = await startAndWait(() =>
      changeUser(admin.id, other.id, { email: to, role: UserRole.ATHLETE }),
    );
    const areFreeAtFirst = await areLinksFree(other);

    await admins.commit();
    await pause(100);

    const areFreeLater = await areLinksFree(other);

    await row.commit();

    expect(await changing.end()).toMatchObject(changedTo(to));
    expect([areFreeAtFirst, areFreeLater]).toEqual([true, false]);
  });
});

describe("an update that asks for no other address", () => {
  it("waits for the person as long as it takes", async () => {
    const [admin, person] = [await createAdminOf(ids), await createHolder(ids)];
    const held = await holdPerson(person.id);
    const naming = await startAndWait(() =>
      changeUser(admin.id, person.id, { email: person.email, name: "Another Name" }),
    );

    await pause(LONGER_THAN_DEADLOCK_MS);
    await held.commit();

    expect(await naming.end()).toMatchObject({
      kind: "answered",
      answer: { name: "Another Name", letter: "NOT_DUE" },
    });
  });

  it("does not wait for the links of the account", async () => {
    const [admin, person] = [await createAdminOf(ids), await createInvited()];
    const { outcome } = await changeBeside(await holdLinksOf(person.id), () =>
      changeUser(admin.id, person.id, { email: person.email, name: "Another Name" }),
    );

    expect(outcome).toMatchObject({ kind: "answered", answer: { letter: "NOT_DUE" } });
    expect(await cleanupRaw.user.count({ where: { name: "Another Name", id: person.id } })).toBe(1);
  });
});
