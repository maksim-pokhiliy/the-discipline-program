import { type User } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { watchAllLogged } from "../../test/all-logged";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import {
  changedTo,
  changeUser,
  createAdminOf,
  createCoachOf,
  createWithoutPassword,
  pictureOf,
  TIMED_OUT,
} from "../../test/changed-address";
import { type HeldTransaction, holdTransaction } from "../../test/concurrency";
import { createTestAssignment } from "../../test/helpers";
import { holdLinksOf, holdPerson, pause, startAndWait } from "../../test/lock-queue";
import { cleanupOrderFixtures, newEmail } from "../../test/order-fixtures";
import { mail } from "../../test/scripted-mail";

vi.mock("@repo/email", async (importOriginal) => {
  const { mailOver } = await import("../../test/scripted-mail");

  return mailOver(await importOriginal());
});
vi.mock("@repo/env/email", async () => (await import("../../test/scripted-mail")).mailEnv);

const DEADLOCK_TIMEOUT_MS = 1_000;
const HELD_FIRST_MS = 500;

const ids = createBillingFixtureIds();

beforeEach(() => {
  watchAllLogged();
  mail.reset();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const holdCoach = (coachId: string): Promise<HeldTransaction> =>
  holdTransaction(
    (tx) => tx.$executeRaw`SELECT 1 FROM app_coach_profiles WHERE id = ${coachId} FOR UPDATE`,
  );

const holdCoachesOf = ({ id }: User): Promise<HeldTransaction> =>
  holdTransaction(
    (tx) =>
      tx.$executeRaw`SELECT 1 FROM app_coach_athlete_assignments WHERE "athleteId" = ${id} FOR UPDATE`,
  );

const changeBehind = async (
  first: HeldTransaction,
  second: HeldTransaction,
  operation: () => Promise<unknown>,
): Promise<{ outcome: unknown; tookMs: number }> => {
  const since = Date.now();
  const changing = await startAndWait(operation);

  await Promise.race([changing.settled, pause(HELD_FIRST_MS)]);
  await first.commit();
  await Promise.race([changing.settled, pause(DEADLOCK_TIMEOUT_MS * 2)]);

  const tookMs = Date.now() - since;

  await second.commit();

  return { outcome: await changing.end(), tookMs };
};

describe("the budget of a change of the address", () => {
  it("holds for the row of the admin, whom the new link names", async () => {
    const [admin, person] = [await createAdminOf(ids), await createWithoutPassword(ids)];
    const before = await pictureOf(person.id);
    const { outcome, tookMs } = await changeBehind(
      await holdLinksOf(person.id),
      await holdPerson(admin.id),
      () => changeUser(admin.id, person.id, { email: newEmail() }),
    );

    expect(outcome).toMatchObject(TIMED_OUT);
    expect(tookMs).toBeLessThan(DEADLOCK_TIMEOUT_MS);
    expect(await pictureOf(person.id)).toEqual(before);
  });

  it("gives the row of the admin all that is left of it", async () => {
    const [admin, person, to] = [
      await createAdminOf(ids),
      await createWithoutPassword(ids),
      newEmail(),
    ];
    const held = await holdPerson(admin.id);
    const changing = await startAndWait(() => changeUser(admin.id, person.id, { email: to }));

    await Promise.race([changing.settled, pause(HELD_FIRST_MS)]);
    await held.commit();

    expect(await changing.end()).toMatchObject(changedTo(to));
  });

  it("is shared by the statements that write what the role needs", async () => {
    const [admin, person] = [await createAdminOf(ids), await createWithoutPassword(ids)];

    const [present, next] = [await createCoachOf(ids), await createCoachOf(ids)];

    await createTestAssignment(present.coachId, person.id);

    const before = await pictureOf(person.id);
    const { outcome, tookMs } = await changeBehind(
      await holdCoachesOf(person),
      await holdCoach(next.coachId),
      () => changeUser(admin.id, person.id, { email: newEmail(), coachIds: [next.coachId] }),
    );

    expect(outcome).toMatchObject(TIMED_OUT);
    expect(tookMs).toBeLessThan(DEADLOCK_TIMEOUT_MS);
    expect(await pictureOf(person.id)).toEqual(before);
  });
});
