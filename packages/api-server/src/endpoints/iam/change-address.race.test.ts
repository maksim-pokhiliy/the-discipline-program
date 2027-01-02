import { type User } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { watchAllLogged } from "../../test/all-logged";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import {
  changedTo,
  changeUser,
  createAdminOf,
  createWithoutPassword,
  INVITE_LINK,
  readUser,
  TAKEN,
  tokenInLetter,
} from "../../test/changed-address";
import { holdLinksOf, holdPerson, raceBehind } from "../../test/lock-queue";
import {
  cleanupOrderFixtures,
  createHolder,
  findAccount,
  listLinksOf,
  listLiveLinksOf,
  listLiveResetLinksOf,
  newEmail,
  PASSWORD_HASH,
} from "../../test/order-fixtures";
import { hasPassword, openPasswordDoor, PASSWORD_DOORS } from "../../test/password-doors";
import { mail } from "../../test/scripted-mail";

import { iamAuthService } from "./auth-service";
import { iamInviteTokenApi } from "./invite-token";
import { iamPasswordResetApi } from "./password-reset";
import { iamUserAdminApi } from "./users-admin";

vi.mock("@repo/email", async (importOriginal) => {
  const { mailOver } = await import("../../test/scripted-mail");

  return mailOver(await importOriginal());
});
vi.mock("@repo/env/email", async () => (await import("../../test/scripted-mail")).mailEnv);

const DONE = { kind: "answered", answer: undefined };
const GONE = { kind: "refused", statusCode: 410 };
const NOT_FOUND = { kind: "refused", statusCode: 404, message: "User not found" };
const RESET_LINK = /http:\/\/localhost:3002\/\S*reset\S*/;

const ids = createBillingFixtureIds();

beforeEach(() => {
  watchAllLogged();
  mail.reset();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const sentTo = () => mail.heard.map(({ address }) => address);

describe("two changes at once", () => {
  it("give one free address to one of two people, the other is 409 at the field", async () => {
    const [admin, first, second, to] = [
      await createAdminOf(ids),
      await createWithoutPassword(ids),
      await createHolder(ids),
      newEmail(),
    ];
    const outcomes = await raceBehind(await holdPerson(admin.id), [
      () => changeUser(admin.id, first.id, { email: to }),
      () => changeUser(admin.id, second.id, { email: to }),
    ]);

    expect(outcomes).toMatchObject([changedTo(to), TAKEN]);
    expect(await readUser(second.id)).toEqual(second);
    expect((await findAccount(to))?.id).toBe(first.id);
    expect(sentTo()).toEqual([to]);
  });

  it("take one person to the address of the second admin, and the first letter's link is dead", async () => {
    const [ada, bea, person] = [
      await createAdminOf(ids),
      await createAdminOf(ids),
      await createWithoutPassword(ids),
    ];
    const [firstTo, secondTo] = [newEmail(), newEmail()];
    const outcomes = await raceBehind(await holdLinksOf(person.id), [
      () => changeUser(ada.id, person.id, { email: firstTo }),
      () => changeUser(bea.id, person.id, { email: secondTo }),
    ]);

    expect(outcomes).toMatchObject([changedTo(firstTo), changedTo(secondTo)]);
    expect(await readUser(person.id)).toMatchObject({ email: secondTo });
    expect(await listLiveLinksOf(person.id)).toMatchObject([{ createdByAdminId: bea.id }]);

    const letters = mail.take();
    const [firstLetter, secondLetter] = [firstTo, secondTo].map((address) =>
      letters.find((letter) => letter.address === address),
    );

    expect(letters).toHaveLength(2);
    await expect(
      iamInviteTokenApi.validate(tokenInLetter({ text: firstLetter?.text })),
    ).rejects.toMatchObject({ statusCode: 410 });
    await expect(
      iamInviteTokenApi.validate(tokenInLetter({ text: secondLetter?.text })),
    ).resolves.toMatchObject({ email: secondTo });
  });

  it("change one person to the same address once, and send one letter", async () => {
    const [ada, bea, person, to] = [
      await createAdminOf(ids),
      await createAdminOf(ids),
      await createWithoutPassword(ids),
      newEmail(),
    ];
    const outcomes = await raceBehind(await holdLinksOf(person.id), [
      () => changeUser(ada.id, person.id, { email: to }),
      () => changeUser(bea.id, person.id, { email: to, name: "Another Name" }),
    ]);

    expect(outcomes).toMatchObject([changedTo(to), changedTo(to, "NOT_DUE")]);
    expect(await readUser(person.id)).toMatchObject({
      email: to,
      name: "Another Name",
      tokenVersion: person.tokenVersion + 1,
    });
    expect(await listLiveLinksOf(person.id)).toMatchObject([{ createdByAdminId: ada.id }]);
    expect(sentTo()).toEqual([to]);
  });
});

describe("a change of the address beside a password being set", () => {
  beforeEach(() => {
    vi.spyOn(iamAuthService, "hashPassword").mockResolvedValue(PASSWORD_HASH);
  });

  it.each(PASSWORD_DOORS)(
    "sends the letter of an account with a password when that was set first, by %s",
    async (door) => {
      const [admin, person, to] = [
        await createAdminOf(ids),
        await createWithoutPassword(ids),
        newEmail(),
      ];
      const setPassword = await openPasswordDoor(door, person.id);
      const [set, changed] = await raceBehind(await holdPerson(person.id), [
        setPassword,
        () => changeUser(admin.id, person.id, { email: to }),
      ]);

      expect({ changed, set }).toMatchObject({
        changed: changedTo(to),
        set: { kind: "answered", answer: { email: person.email } },
      });
      expect(await hasPassword(person.id)).toBe(true);
      expect(await listLiveLinksOf(person.id)).toEqual([]);

      const { text = "" } = mail.takeOne();

      expect(text).toContain("Your password is the same.");
      expect(text).not.toMatch(INVITE_LINK);
    },
  );

  it.each(PASSWORD_DOORS)("leaves no way in when it was first, by %s", async (door) => {
    const [admin, person, to] = [
      await createAdminOf(ids),
      await createWithoutPassword(ids),
      newEmail(),
    ];
    const setPassword = await openPasswordDoor(door, person.id);
    const [changed, set] = await raceBehind(await holdPerson(person.id), [
      () => changeUser(admin.id, person.id, { email: to }),
      setPassword,
    ]);

    expect({ changed, set }).toMatchObject({ changed: changedTo(to), set: GONE });
    expect(await hasPassword(person.id)).toBe(false);
    expect(await listLiveLinksOf(person.id)).toMatchObject([{ createdByAdminId: admin.id }]);
  });
});

describe("a change of the address beside a new password asked for", () => {
  it("kills the link that was written first", async () => {
    const [admin, person, to] = [await createAdminOf(ids), await createHolder(ids), newEmail()];
    const [asked, changed] = await raceBehind(await holdLinksOf(person.id), [
      () => iamPasswordResetApi.request(person.email),
      () => changeUser(admin.id, person.id, { email: to }),
    ]);

    expect({ changed, asked }).toMatchObject({ changed: changedTo(to), asked: DONE });
    expect(await listLiveResetLinksOf(person.id)).toEqual([]);
    expect(sentTo().sort()).toEqual([person.email, to].sort());
  });

  it("sends nothing to the old address when the change was first", async () => {
    const [admin, person, to] = [await createAdminOf(ids), await createHolder(ids), newEmail()];
    const [changed, asked] = await raceBehind(await holdLinksOf(person.id), [
      () => changeUser(admin.id, person.id, { email: to }),
      () => iamPasswordResetApi.request(person.email),
    ]);

    expect({ changed, asked }).toMatchObject({ changed: changedTo(to), asked: DONE });
    expect(await listLiveResetLinksOf(person.id)).toEqual([]);
    expect(sentTo()).toEqual([to]);
    expect(mail.takeOne().text).not.toMatch(RESET_LINK);
  });
});

const repeatBy = (admin: User, person: User) => () =>
  iamUserAdminApi.resendInvite(admin.id, person.id);

describe("a change of the address beside the admin's repeat of the invitation", () => {
  it("kills the link that was written first", async () => {
    const [admin, person, to] = [
      await createAdminOf(ids),
      await createWithoutPassword(ids),
      newEmail(),
    ];
    const [repeated, changed] = await raceBehind(await holdLinksOf(person.id), [
      repeatBy(admin, person),
      () => changeUser(admin.id, person.id, { email: to }),
    ]);

    expect({ changed, repeated }).toMatchObject({
      changed: changedTo(to),
      repeated: { kind: "answered" },
    });

    const letters = mail.take();
    const [old, fresh] = [person.email, to].map((address) =>
      letters.find((letter) => letter.address === address),
    );

    await expect(
      iamInviteTokenApi.validate(tokenInLetter({ text: old?.text })),
    ).rejects.toMatchObject({ statusCode: 410 });
    await expect(
      iamInviteTokenApi.validate(tokenInLetter({ text: fresh?.text })),
    ).resolves.toMatchObject({ email: to });
    expect(await listLiveLinksOf(person.id)).toHaveLength(1);
  });

  it("has its link replaced by a letter to the new address when it was first", async () => {
    const [admin, person, to] = [
      await createAdminOf(ids),
      await createWithoutPassword(ids),
      newEmail(),
    ];
    const [changed, repeated] = await raceBehind(await holdLinksOf(person.id), [
      () => changeUser(admin.id, person.id, { email: to }),
      repeatBy(admin, person),
    ]);

    expect({ changed, repeated }).toMatchObject({
      changed: changedTo(to),
      repeated: { kind: "answered" },
    });
    expect(sentTo()).toEqual([to, to]);
    expect(await listLiveLinksOf(person.id)).toHaveLength(1);
    expect(await listLinksOf(person.id)).toHaveLength(2);
  });
});

describe("a change of the address beside a deletion of the user", () => {
  it("is 404 when the deletion was first", async () => {
    const [admin, person, to] = [await createAdminOf(ids), await createHolder(ids), newEmail()];
    const [deleted, changed] = await raceBehind(await holdPerson(person.id), [
      () => iamUserAdminApi.deleteUser(admin.id, person.id),
      () => changeUser(admin.id, person.id, { email: to }),
    ]);

    expect({ changed, deleted }).toMatchObject({ changed: NOT_FOUND, deleted: DONE });
    expect((await readUser(person.id)).deletedAt).not.toBeNull();
    expect(await findAccount(to)).toBeNull();
    expect(sentTo()).toEqual([]);
  });

  it("leaves a deleted user, two free addresses and a dead link when it was first", async () => {
    const [admin, person, to] = [
      await createAdminOf(ids),
      await createWithoutPassword(ids),
      newEmail(),
    ];
    const [changed, deleted] = await raceBehind(await holdPerson(person.id), [
      () => changeUser(admin.id, person.id, { email: to }),
      () => iamUserAdminApi.deleteUser(admin.id, person.id),
    ]);

    expect({ changed, deleted }).toMatchObject({ changed: changedTo(to), deleted: DONE });
    expect((await readUser(person.id)).deletedAt).not.toBeNull();
    expect(await findAccount(to)).toBeNull();
    expect(await findAccount(person.email)).toBeNull();
    await expect(
      iamInviteTokenApi.consume(tokenInLetter(mail.takeOne()), { password: "a new password 27" }),
    ).rejects.toMatchObject({ statusCode: 410 });
  });
});
