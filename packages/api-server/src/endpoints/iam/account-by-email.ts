import { Role } from "@prisma/client";

import { UserRole } from "@repo/contracts/iam/auth";
import { InternalServerError } from "@repo/errors";

import { type TxClient } from "../../db/tx";

import { applyRoleEnter } from "./users-admin-role-lifecycle";

const PENDING_TIMEZONE = "UTC";
const WITHDRAWN_LINK_MARK = "withdrawn:";

export const MOVED_LINK_MARK = "moved:";

export type AddressOwner =
  | { kind: "NOBODY" }
  | { kind: "ATHLETE_WITHOUT_PASSWORD"; userId: string }
  | { kind: "WITH_PASSWORD"; userId: string }
  | { kind: "OUT_OF_REACH"; userId: string };

type AddressRow = { id: string; role: Role; hasPassword: boolean; isDeleted: boolean };

export const readAddressOwner = async (
  client: Pick<TxClient, "$queryRaw">,
  email: string,
): Promise<AddressOwner> => {
  const [row] = await client.$queryRaw<AddressRow[]>`
    SELECT id, role, password IS NOT NULL AS "hasPassword", "deletedAt" IS NOT NULL AS "isDeleted"
    FROM users
    WHERE email = ${email}
  `;

  if (row === undefined) {
    return { kind: "NOBODY" };
  }

  if (row.isDeleted) {
    return { kind: "OUT_OF_REACH", userId: row.id };
  }

  if (row.hasPassword) {
    return { kind: "WITH_PASSWORD", userId: row.id };
  }

  return row.role === Role.ATHLETE
    ? { kind: "ATHLETE_WITHOUT_PASSWORD", userId: row.id }
    : { kind: "OUT_OF_REACH", userId: row.id };
};

export const createPendingAthleteInTx = async (
  tx: TxClient,
  { email, name }: { email: string; name: string },
): Promise<{ userId: string; isCreated: boolean }> => {
  const [created] = await tx.user.createManyAndReturn({
    data: {
      email,
      name,
      isNameFromPurchase: true,
      role: Role.ATHLETE,
      timezone: PENDING_TIMEZONE,
    },
    skipDuplicates: true,
    select: { id: true },
  });

  if (created !== undefined) {
    await applyRoleEnter(tx, created.id, UserRole.ATHLETE, undefined);

    return { userId: created.id, isCreated: true };
  }

  const owner = await readAddressOwner(tx, email);

  if (owner.kind === "NOBODY") {
    throw new InternalServerError("The account of an address was gone before it was read");
  }

  return { userId: owner.userId, isCreated: false };
};

export const holdLiveLinksInTx = async (
  tx: Pick<TxClient, "$executeRaw">,
  userId: string,
): Promise<void> => {
  await tx.$executeRaw`
    SELECT 1 FROM app_user_invite_tokens
    WHERE "userId" = ${userId} AND "consumedAt" IS NULL
    ORDER BY id FOR UPDATE
  `;
  await tx.$executeRaw`
    SELECT 1 FROM app_password_reset_tokens
    WHERE "userId" = ${userId} AND "consumedAt" IS NULL
    ORDER BY id FOR UPDATE
  `;
};

export const endResetLinksInTx = async (tx: TxClient, userId: string, now: Date): Promise<void> => {
  await tx.passwordResetToken.updateMany({
    where: { userId, consumedAt: null },
    data: { consumedAt: now },
  });
};

export const withdrawLinksInTx = async (
  tx: Pick<TxClient, "$executeRaw">,
  userId: string,
  { isCounted = true }: { isCounted?: boolean } = {},
): Promise<void> => {
  const mark = isCounted ? WITHDRAWN_LINK_MARK : MOVED_LINK_MARK;

  await tx.$executeRaw`
    UPDATE app_user_invite_tokens SET "tokenHash" = ${mark} || id WHERE "userId" = ${userId}
  `;
};

export const moveAddressInTx = async (
  tx: TxClient,
  {
    userId,
    from,
    to,
    by = "BUYER",
  }: { userId: string; from: string; to: string; by?: "BUYER" | "ADMIN" },
): Promise<"MOVED" | "NOT_EXPECTED_ACCOUNT" | "ADDRESS_TAKEN"> => {
  const isByAdmin = by === "ADMIN";
  const expected = {
    id: userId,
    email: from,
    deletedAt: null,
    ...(isByAdmin ? {} : { password: null }),
  };
  const account = await tx.user.findFirst({ where: expected, select: { id: true } });

  if (account === null) {
    return "NOT_EXPECTED_ACCOUNT";
  }

  if ((await readAddressOwner(tx, to)).kind !== "NOBODY") {
    return "ADDRESS_TAKEN";
  }

  const { count } = await tx.user.updateMany({
    where: expected,
    data: {
      email: to,
      ...(isByAdmin ? { emailVerified: null, tokenVersion: { increment: 1 } } : {}),
    },
  });

  return count === 0 ? "NOT_EXPECTED_ACCOUNT" : "MOVED";
};
