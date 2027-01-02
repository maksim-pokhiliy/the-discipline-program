import { type User } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";

import { type AllLogged, watchAllLogged } from "../../test/all-logged";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import {
  changedTo,
  changeUser,
  createAdminOf,
  createCoachOf,
  createWithoutPassword,
  pictureOf,
  readUser,
  TAKEN,
} from "../../test/changed-address";
import { outcomeOf } from "../../test/concurrency";
import {
  type HeadCoachSlot,
  releaseHeadCoachSlotAfter,
  takeHeadCoachSlot,
} from "../../test/head-coach-slot";
import { cleanupOrderFixtures, createHolder, newEmail } from "../../test/order-fixtures";
import { mail } from "../../test/scripted-mail";

import { iamUserAdminApi } from "./users-admin";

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

const PEOPLE: [name: string, create: () => Promise<User>][] = [
  ["with a password", () => createHolder(ids)],
  ["without a password", () => createWithoutPassword(ids)],
];

describe("an address that an admin changes", () => {
  it.each(PEOPLE)("is in the answer and in the row, for an account %s", async (_name, create) => {
    const [admin, person, to] = [await createAdminOf(ids), await create(), newEmail()];
    const answer = await changeUser(admin.id, person.id, { email: to });

    expect(answer).toMatchObject({
      id: person.id,
      email: to,
      name: person.name,
      role: UserRole.ATHLETE,
      letter: "SENT",
    });
    expect(await readUser(person.id)).toMatchObject({
      email: to,
      name: person.name,
      role: person.role,
      timezone: person.timezone,
      locale: person.locale,
      password: person.password,
      deletedAt: null,
    });
  });

  it("is written without the capitals and the spaces around it", async () => {
    const [admin, person, to] = [await createAdminOf(ids), await createHolder(ids), newEmail()];

    expect(
      await changeUser(admin.id, person.id, { email: `  ${to.toUpperCase()} ` }),
    ).toMatchObject({ email: to, letter: "SENT" });
    expect(await readUser(person.id)).toMatchObject({ email: to });
    expect(mail.takeOne().to).toEqual({ email: to });
  });

  it("may be the one that a deleted user had", async () => {
    const [admin, gone, person] = [
      await createAdminOf(ids),
      await createHolder(ids),
      await createHolder(ids),
    ];

    await iamUserAdminApi.deleteUser(admin.id, gone.id);

    expect(await changeUser(admin.id, person.id, { email: gone.email })).toMatchObject({
      email: gone.email,
      letter: "SENT",
    });
    expect((await readUser(gone.id)).deletedAt).not.toBeNull();
  });

  it("may be the admin's own", async () => {
    const [admin, to] = [await createAdminOf(ids), newEmail()];

    expect(await changeUser(admin.id, admin.id, { email: to })).toMatchObject({
      id: admin.id,
      email: to,
      letter: "SENT",
    });
    expect((await readUser(admin.id)).tokenVersion).not.toBe(admin.tokenVersion);
  });
});

const OWNERS: [name: string, create: () => Promise<User>][] = [
  ...PEOPLE,
  ["of a coach", async () => (await createCoachOf(ids)).user],
];

describe("an address that another account has", () => {
  it.each(OWNERS)(
    "is 409 at the field and writes nothing: an account %s",
    async (_name, create) => {
      const [admin, owner, person] = [
        await createAdminOf(ids),
        await create(),
        await createHolder(ids),
      ];
      const before = [await pictureOf(person.id), await pictureOf(owner.id)];

      expect(
        await outcomeOf(
          changeUser(admin.id, person.id, { email: owner.email, name: "Another Name" }),
        ),
      ).toMatchObject(TAKEN);
      expect([await pictureOf(person.id), await pictureOf(owner.id)]).toEqual(before);
      expect(mail.take()).toEqual([]);
      expect(logged.lines).toEqual([]);
    },
  );
});

const withoutStamp = async (userId: string) => {
  const { user, ...rest } = await pictureOf(userId);

  return { ...rest, user: { ...user, updatedAt: null } };
};

describe("an update that asks for no other address", () => {
  it.each<[name: string, ask: (person: User) => { email?: string; timezone?: string }]>([
    ["the present address", ({ email }) => ({ email })],
    [
      "the present address in capitals and with spaces",
      ({ email }) => ({ email: ` ${email.toUpperCase()}  ` }),
    ],
    ["no address", ({ timezone }) => ({ timezone })],
  ])("changes nothing, ends no session and sends nothing: %s", async (_name, ask) => {
    const [admin, person] = [await createAdminOf(ids), await createWithoutPassword(ids)];
    const before = await withoutStamp(person.id);

    expect(await outcomeOf(changeUser(admin.id, person.id, ask(person)))).toMatchObject(
      changedTo(person.email, "NOT_DUE"),
    );

    expect(await withoutStamp(person.id)).toMatchObject({
      user: before.user,
      links: before.links,
      resetLinks: before.resetLinks,
    });
    expect(mail.take()).toEqual([]);
    expect(logged.lines).toEqual([]);
  });

  it("writes the rest of it beside the present address", async () => {
    const [admin, person] = [await createAdminOf(ids), await createHolder(ids)];

    expect(
      await changeUser(admin.id, person.id, { email: person.email, name: "Another Name" }),
    ).toMatchObject({ email: person.email, name: "Another Name", letter: "NOT_DUE" });
    expect((await readUser(person.id)).tokenVersion).toBe(person.tokenVersion);
  });
});

describe("who may not change an address", () => {
  it.each<[name: string, create: () => Promise<User>]>([
    ["a head coach", () => createHolder(ids, { role: "HEAD_COACH" })],
    ["a coach", async () => (await createCoachOf(ids)).user],
    ["an athlete", () => createHolder(ids)],
  ])("is 403 for %s and writes nothing", async (_name, create) => {
    const [actor, person] = [await create(), await createHolder(ids)];
    const before = await pictureOf(person.id);

    expect(await outcomeOf(changeUser(actor.id, person.id, { email: newEmail() }))).toMatchObject({
      kind: "refused",
      statusCode: 403,
      message: "Admin role required",
    });
    expect(await pictureOf(person.id)).toEqual(before);
  });

  it("is 404 for a user who is deleted or was never there", async () => {
    const [admin, gone] = [await createAdminOf(ids), await createHolder(ids)];

    await iamUserAdminApi.deleteUser(admin.id, gone.id);

    for (const id of [gone.id, "no-such-user"]) {
      expect(await outcomeOf(changeUser(admin.id, id, { email: newEmail() }))).toMatchObject({
        kind: "refused",
        statusCode: 404,
        message: "User not found",
      });
    }
  });
});
