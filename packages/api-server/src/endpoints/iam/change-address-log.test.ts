import { type User } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type AllLogged, watchAllLogged } from "../../test/all-logged";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import {
  changeUser,
  createAdminOf,
  createWithoutPassword,
  INVITE_LINK,
  TAKEN,
  TIMED_OUT,
} from "../../test/changed-address";
import { outcomeOf } from "../../test/concurrency";
import { holdLinksOf } from "../../test/lock-queue";
import { cleanupOrderFixtures, createHolder, newEmail } from "../../test/order-fixtures";
import { mail } from "../../test/scripted-mail";

vi.mock("@repo/email", async (importOriginal) => {
  const { mailOver } = await import("../../test/scripted-mail");

  return mailOver(await importOriginal());
});
vi.mock("@repo/env/email", async () => (await import("../../test/scripted-mail")).mailEnv);

const NAME = "Zoreslava Personenko";

const ids = createBillingFixtureIds();

let logged: AllLogged;

beforeEach(() => {
  logged = watchAllLogged();
  mail.reset();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const changedLine = (admin: User, person: User) => ({
  level: "info",
  event: "user.email_changed",
  data: { actorId: admin.id, userId: person.id },
});

describe("the log of a change of the address", () => {
  it.each<[name: string, create: () => Promise<User>]>([
    ["with a password", () => createHolder(ids, { name: NAME })],
    ["without a password", () => createWithoutPassword(ids, { name: NAME })],
  ])("is one line with who and whom, and nothing else: an account %s", async (_name, create) => {
    const [admin, person, to] = [await createAdminOf(ids), await create(), newEmail()];

    await changeUser(admin.id, person.id, { email: to });

    const { text = "" } = mail.takeOne();
    const plainToken = INVITE_LINK.exec(text)?.[1];

    expect(logged.lines).toEqual([changedLine(admin, person)]);
    expect(logged.leaksOf(to, person.email, admin.email, NAME, admin.name, plainToken)).toEqual([]);
  });

  it("has no line for a refused address, and names neither address", async () => {
    const [admin, owner, person] = [
      await createAdminOf(ids),
      await createHolder(ids),
      await createHolder(ids, { name: NAME }),
    ];

    expect(await outcomeOf(changeUser(admin.id, person.id, { email: owner.email }))).toMatchObject(
      TAKEN,
    );
    expect(logged.lines).toEqual([]);
    expect(logged.leaksOf(owner.email, person.email, NAME)).toEqual([]);
  });

  it("has no line for a wait that ran out, and names neither address", async () => {
    const [admin, person, to] = [
      await createAdminOf(ids),
      await createHolder(ids, { name: NAME }),
      newEmail(),
    ];
    const held = await holdLinksOf(person.id);

    try {
      expect(await outcomeOf(changeUser(admin.id, person.id, { email: to }))).toMatchObject(
        TIMED_OUT,
      );
    } finally {
      await held.commit();
    }

    expect(logged.lines).toEqual([]);
    expect(logged.leaksOf(to, person.email, NAME)).toEqual([]);
  });
});
