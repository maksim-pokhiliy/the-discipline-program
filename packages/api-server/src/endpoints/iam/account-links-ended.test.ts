import { afterEach, describe, expect, it } from "vitest";

import { prisma } from "../../db/client";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import { createWithoutPassword, inviteLinkTo, readUser } from "../../test/changed-address";
import { outcomeOf } from "../../test/concurrency";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createHolder,
  createInvitingCoach,
  createLink,
  createResetLink,
  deleteAccount,
  listLinksOf,
  listLiveResetLinksOf,
  newEmail,
  useUpLetters,
} from "../../test/order-fixtures";
import { MS_PER_HOUR } from "../../test/purchase-stand";

import { endResetLinksInTx, moveAddressInTx, withdrawLinksInTx } from "./account-by-email";
import { iamInviteTokenApi } from "./invite-token";

const ids = createBillingFixtureIds();

afterEach(async () => {
  await cleanupOrderFixtures(ids);
});

const moveByAdmin = (input: { userId: string; from: string; to: string }) =>
  prisma.$transaction((tx) => moveAddressInTx(tx, { ...input, by: "ADMIN" }));

const CONFIRMED = { emailVerified: new Date("2026-01-01T00:00:00.000Z"), tokenVersion: 4 };

describe("moveAddressInTx by an admin", () => {
  it.each([
    ["with a password", createHolder],
    ["without a password", createWithoutPassword],
  ])("moves an account %s, ends its sessions and unconfirms it", async (_name, create) => {
    const [person, to] = [await create(ids, CONFIRMED), newEmail()];

    expect(await moveByAdmin({ userId: person.id, from: person.email, to })).toBe("MOVED");
    expect(await readUser(person.id)).toMatchObject({
      email: to,
      emailVerified: null,
      tokenVersion: 5,
      password: person.password,
      name: person.name,
    });
  });

  it("does not move an account whose address is another one by now", async () => {
    const person = await createHolder(ids, CONFIRMED);

    expect(await moveByAdmin({ userId: person.id, from: newEmail(), to: newEmail() })).toBe(
      "NOT_EXPECTED_ACCOUNT",
    );
    expect(await readUser(person.id)).toEqual(person);
  });

  it("does not move a deleted account", async () => {
    const person = await createHolder(ids);

    await deleteAccount(person, new Date());

    const { email } = await readUser(person.id);

    expect(await moveByAdmin({ userId: person.id, from: email, to: newEmail() })).toBe(
      "NOT_EXPECTED_ACCOUNT",
    );
    expect((await readUser(person.id)).email).toBe(email);
  });

  it("does not take the address of another account", async () => {
    const [person, owner] = [await createHolder(ids, CONFIRMED), await createHolder(ids)];

    expect(await moveByAdmin({ userId: person.id, from: person.email, to: owner.email })).toBe(
      "ADDRESS_TAKEN",
    );
    expect(await readUser(person.id)).toEqual(person);
  });
});

describe("moveAddressInTx for the buyer's repair", () => {
  it("writes the address and nothing else", async () => {
    const [person, to] = [await createWithoutPassword(ids, CONFIRMED), newEmail()];

    expect(
      await prisma.$transaction((tx) =>
        moveAddressInTx(tx, { userId: person.id, from: person.email, to }),
      ),
    ).toBe("MOVED");
    expect(await readUser(person.id)).toMatchObject({ ...CONFIRMED, email: to, password: null });
  });

  it("leaves an account with a password alone", async () => {
    const person = await createHolder(ids, CONFIRMED);

    expect(
      await prisma.$transaction((tx) =>
        moveAddressInTx(tx, { userId: person.id, from: person.email, to: newEmail() }),
      ),
    ).toBe("NOT_EXPECTED_ACCOUNT");
    expect(await readUser(person.id)).toEqual(person);
  });
});

const giveEveryKind = async (userId: string) => {
  for (const kind of ["live", "used", "expired"] as const) {
    await inviteLinkTo(userId, kind);
  }

  return listLinksOf(userId);
};

describe("withdrawLinksInTx", () => {
  it("marks every invitation of the account moved, and keeps every row, when it does not count", async () => {
    const [person, neighbour] = [
      await createWithoutPassword(ids),
      await createWithoutPassword(ids),
    ];
    const before = await giveEveryKind(person.id);
    const others = await giveEveryKind(neighbour.id);

    await prisma.$transaction((tx) => withdrawLinksInTx(tx, person.id, { isCounted: false }));

    expect(await listLinksOf(person.id)).toEqual(
      before.map((link) => ({ ...link, tokenHash: `moved:${link.id}` })),
    );
    expect(await listLinksOf(neighbour.id)).toEqual(others);
  });

  it("marks them withdrawn as today when nothing is said", async () => {
    const person = await createWithoutPassword(ids);
    const before = await giveEveryKind(person.id);

    await prisma.$transaction((tx) => withdrawLinksInTx(tx, person.id));

    expect(await listLinksOf(person.id)).toEqual(
      before.map((link) => ({ ...link, tokenHash: `withdrawn:${link.id}` })),
    );
  });
});

const markLinks = async (userId: string, mark: "moved" | "withdrawn"): Promise<void> => {
  for (const { id } of await listLinksOf(userId)) {
    await cleanupRaw.userInviteToken.update({
      where: { id },
      data: { tokenHash: `${mark}:${id}` },
    });
  }
};

const issueAgain = (userId: string) =>
  outcomeOf(
    prisma.$transaction((tx) =>
      iamInviteTokenApi.issueWithinLimitInTx(tx, { userId, createdByAdminId: null }),
    ),
  );

const TOO_MANY = { kind: "refused", statusCode: 429 };

describe("the limit of three letters in 24 hours", () => {
  it("does not count the links that a change of the address ended", async () => {
    const person = await createWithoutPassword(ids);

    await useUpLetters(person.id, new Date());
    await markLinks(person.id, "moved");

    for (let count = 0; count < 3; count += 1) {
      expect(await issueAgain(person.id)).toMatchObject({ kind: "answered" });
    }

    expect(await issueAgain(person.id)).toMatchObject(TOO_MANY);
  });

  it("counts the links that the buyer's own repair withdrew", async () => {
    const person = await createWithoutPassword(ids);

    await useUpLetters(person.id, new Date());
    await markLinks(person.id, "withdrawn");

    expect(await issueAgain(person.id)).toMatchObject(TOO_MANY);
  });
});

describe("the letter that a dead link may ask for", () => {
  it.each([
    ["a buyer's account", null, true],
    ["an account that a coach invited", "coach", false],
  ])("is judged after the links were marked as before: %s", async (_name, issuer, isPossible) => {
    const person = await createWithoutPassword(ids);
    const issuerId = issuer === null ? null : (await createInvitingCoach(ids)).id;

    await inviteLinkTo(person.id, "used", issuerId);
    await markLinks(person.id, "moved");

    const admin = await createHolder(ids, { role: "ADMIN" });
    const dead = await inviteLinkTo(person.id, "expired", admin.id);

    expect(await iamInviteTokenApi.canAskForLetter(dead)).toBe(isPossible);
  });
});

describe("endResetLinksInTx", () => {
  it("uses up the live reset links of that user and touches no other row", async () => {
    const [person, neighbour] = [await createHolder(ids), await createHolder(ids)];
    const now = new Date();
    const usedAt = new Date(now.getTime() - MS_PER_HOUR);
    const [live, used, other] = [
      await createResetLink(person.id, now),
      await createResetLink(person.id, usedAt),
      await createResetLink(neighbour.id, now),
    ];
    const { plainToken } = await createLink(person.id, { createdAt: now });

    await cleanupRaw.passwordResetToken.update({
      where: { id: used.id },
      data: { consumedAt: usedAt },
    });
    await prisma.$transaction((tx) => endResetLinksInTx(tx, person.id, now));

    const read = (id: string) => cleanupRaw.passwordResetToken.findUniqueOrThrow({ where: { id } });

    expect(await read(live.id)).toEqual({ ...live, consumedAt: now });
    expect(await read(used.id)).toEqual({ ...used, consumedAt: usedAt });
    expect(await listLiveResetLinksOf(neighbour.id)).toEqual([other]);
    await expect(iamInviteTokenApi.validate(plainToken)).resolves.toMatchObject({
      email: person.email,
    });
  });
});
