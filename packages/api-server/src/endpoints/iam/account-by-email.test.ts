import { Role } from "@prisma/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { prisma } from "../../db/client";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import { createGate, untilBlockedOrSettled } from "../../test/concurrency";
import {
  type HeadCoachSlot,
  releaseHeadCoachSlotAfter,
  takeHeadCoachSlot,
} from "../../test/head-coach-slot";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createAccount,
  createHolder,
  deleteAccount,
  findAccount,
  newEmail,
  readAccount,
} from "../../test/order-fixtures";
import { BUYER_NAME } from "../../test/order-flows";

import { createPendingAthleteInTx, moveAddressInTx, readAddressOwner } from "./account-by-email";

const RACE_TIMEOUT_MS = 20_000;

const ids = createBillingFixtureIds();
let slot: HeadCoachSlot | undefined;

beforeAll(async () => {
  slot = await takeHeadCoachSlot();
});

afterEach(async () => {
  await takeHeadCoachSlot();
});

afterAll(async () => {
  await releaseHeadCoachSlotAfter(slot, () => cleanupOrderFixtures(ids));
});

describe("readAddressOwner", () => {
  it("is NOBODY for an address no account has", async () => {
    expect(await readAddressOwner(cleanupRaw, newEmail())).toEqual({ kind: "NOBODY" });
  });

  it("is NOBODY for an address a deleted account has given up", async () => {
    const account = await createHolder(ids);

    await deleteAccount(account, new Date());

    expect(await readAddressOwner(cleanupRaw, account.email)).toEqual({ kind: "NOBODY" });
  });

  it("is the athlete who never set a password", async () => {
    const account = await createAccount(ids);

    expect(await readAddressOwner(cleanupRaw, account.email)).toEqual({
      kind: "ATHLETE_WITHOUT_PASSWORD",
      userId: account.id,
    });
  });

  it.each(Object.values(Role))("is WITH_PASSWORD for the role %s with one", async (role) => {
    const account = await createHolder(ids, { role });

    expect(await readAddressOwner(cleanupRaw, account.email)).toEqual({
      kind: "WITH_PASSWORD",
      userId: account.id,
    });
  });

  it.each([Role.COACH, Role.HEAD_COACH, Role.ADMIN])(
    "is OUT_OF_REACH for the role %s without a password",
    async (role) => {
      const account = await createAccount(ids, { role });

      expect(await readAddressOwner(cleanupRaw, account.email)).toEqual({
        kind: "OUT_OF_REACH",
        userId: account.id,
      });
    },
  );

  it.each([
    ["with a password", createHolder],
    ["without a password", createAccount],
  ])("is OUT_OF_REACH for a deleted account %s that still has the address", async (_name, make) => {
    const account = await make(ids, { deletedAt: new Date() });

    expect(await readAddressOwner(cleanupRaw, account.email)).toEqual({
      kind: "OUT_OF_REACH",
      userId: account.id,
    });
  });

  it("is read by the client of the application as by the transaction", async () => {
    const account = await createAccount(ids, { deletedAt: new Date() });
    const owner = { kind: "OUT_OF_REACH", userId: account.id };

    expect(await readAddressOwner(prisma, account.email)).toEqual(owner);
    expect(await prisma.$transaction((tx) => readAddressOwner(tx, account.email))).toEqual(owner);
  });
});

describe("createPendingAthleteInTx", () => {
  it("makes an athlete with the name, no password, UTC and an empty profile", async () => {
    const email = newEmail();
    const made = await prisma.$transaction((tx) =>
      createPendingAthleteInTx(tx, { email, name: BUYER_NAME }),
    );

    expect(
      await cleanupRaw.user.findUniqueOrThrow({
        where: { email },
        include: { athleteProfile: true, coachProfile: true },
      }),
    ).toMatchObject({
      id: made.userId,
      role: Role.ATHLETE,
      name: BUYER_NAME,
      password: null,
      emailVerified: null,
      timezone: "UTC",
      deletedAt: null,
      athleteProfile: { userId: made.userId },
      coachProfile: null,
    });
    expect(made.isCreated).toBe(true);
  });

  it("finds the account there is and changes nothing of it", async () => {
    const account = await createAccount(ids, {
      name: "Name Of The Coach",
      timezone: "Europe/Lisbon",
    });

    await cleanupRaw.athleteProfile.create({ data: { userId: account.id } });

    const readAll = () =>
      cleanupRaw.user.findUniqueOrThrow({
        where: { id: account.id },
        include: { athleteProfile: true },
      });
    const before = await readAll();

    expect(
      await prisma.$transaction((tx) =>
        createPendingAthleteInTx(tx, { email: account.email, name: BUYER_NAME }),
      ),
    ).toEqual({ userId: account.id, isCreated: false });
    expect(await readAll()).toEqual(before);
  });

  it("leaves one account for two open transactions, and the second goes on with the first's id", async () => {
    const email = newEmail();
    const gate = createGate();
    const first = prisma.$transaction(
      async (tx) => {
        const made = await createPendingAthleteInTx(tx, { email, name: BUYER_NAME });

        await gate.pass();

        return made;
      },
      { timeout: RACE_TIMEOUT_MS },
    );

    await Promise.race([gate.reached, first]);

    const second = prisma.$transaction(
      async (tx) => {
        const made = await createPendingAthleteInTx(tx, { email, name: "Second Name" });
        const seen = await tx.user.update({
          where: { id: made.userId },
          data: { timezone: "Europe/Kyiv" },
        });

        return { ...made, seenEmail: seen.email };
      },
      { timeout: RACE_TIMEOUT_MS },
    );

    await untilBlockedOrSettled("users", second);
    gate.open();

    const [made, found] = await Promise.all([first, second]);

    expect([made.isCreated, found.isCreated]).toEqual([true, false]);
    expect(found).toMatchObject({ userId: made.userId, seenEmail: email });
    expect(await readAccount(email)).toMatchObject({
      id: made.userId,
      name: BUYER_NAME,
      timezone: "Europe/Kyiv",
    });
  });
});

describe("moveAddressInTx", () => {
  let to: string;

  beforeEach(() => {
    to = newEmail();
  });

  const move = (userId: string, from: string, address = to) =>
    prisma.$transaction((tx) => moveAddressInTx(tx, { userId, from, to: address }));

  it("moves an account without a password to an address nobody has", async () => {
    const account = await createAccount(ids);

    expect(await move(account.id, account.email)).toBe("MOVED");
    expect(await findAccount(account.email)).toBeNull();
    expect(await readAccount(to)).toEqual({
      ...account,
      email: to,
      updatedAt: expect.any(Date),
    });
  });

  it("moves to an address a deleted account has given up", async () => {
    const account = await createAccount(ids);
    const gone = await createHolder(ids);

    await deleteAccount(gone, new Date());

    expect(await move(account.id, account.email, gone.email)).toBe("MOVED");
    expect(await readAccount(gone.email)).toMatchObject({ id: account.id });
  });

  it.each([
    ["has a password", () => createHolder(ids), ({ email }: { email: string }) => email],
    ["has another address by now", () => createAccount(ids), () => newEmail()],
    [
      "is deleted",
      () => createAccount(ids, { deletedAt: new Date() }),
      ({ email }: { email: string }) => email,
    ],
  ] as const)("writes nothing when the account %s", async (_name, make, fromOf) => {
    const account = await make();

    expect(await move(account.id, fromOf(account))).toBe("NOT_EXPECTED_ACCOUNT");
    expect(await readAccount(account.email)).toEqual(account);
    expect(await findAccount(to)).toBeNull();
  });

  it.each([
    ["an athlete without a password", {}],
    ["an account with a password", { password: "synthetic-password-hash" }],
    ["a coach", { role: Role.COACH }],
    ["a deleted account that still has it", { deletedAt: new Date() }],
  ])("writes nothing when the new address belongs to %s", async (_name, overrides) => {
    const account = await createAccount(ids);
    const owner = await createAccount(ids, overrides);

    expect(await move(account.id, account.email, owner.email)).toBe("ADDRESS_TAKEN");
    expect(await readAccount(account.email)).toEqual(account);
    expect(await readAccount(owner.email)).toEqual(owner);
  });

  it("ends the transaction with the error of the index when the address is taken after the look", async () => {
    const account = await createAccount(ids);
    const gate = createGate();
    const rival = cleanupRaw.$transaction(
      async (tx) => {
        await tx.user.create({ data: { email: to, name: "Rival" } });
        await gate.pass();
      },
      { timeout: RACE_TIMEOUT_MS },
    );

    await gate.reached;

    const moving = prisma.$transaction(
      (tx) => moveAddressInTx(tx, { userId: account.id, from: account.email, to }),
      { timeout: RACE_TIMEOUT_MS },
    );

    await untilBlockedOrSettled("users", moving);
    gate.open();
    await rival;

    await expect(moving).rejects.toThrow(/unique constraint/i);
    expect(await readAccount(account.email)).toEqual(account);
    expect(await readAccount(to)).toMatchObject({ name: "Rival" });
  });
});
