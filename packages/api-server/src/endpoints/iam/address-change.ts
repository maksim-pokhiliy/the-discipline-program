import { ConflictError } from "@repo/errors";

import { type TxClient } from "../../db/tx";
import { findOrThrow } from "../../utils";

import {
  endResetLinksInTx,
  holdLiveLinksInTx,
  moveAddressInTx,
  withdrawLinksInTx,
} from "./account-by-email";
import { iamInviteTokenApi, lockAccountLinks } from "./invite-token";
import { type LockBudget } from "./lock-budget";

const STATEMENTS_ON_LINKS = 2;

type ChangeAddressInput = { userId: string; actorId: string; to: string; budget: LockBudget };

type HeldAccount = { email: string; hasPassword: boolean };

export type AddressChange = { link: { plainToken: string; expiresAt: Date } | null };

const readUnderLock = async (tx: TxClient, userId: string): Promise<HeldAccount | null> => {
  const [account] = await tx.$queryRaw<HeldAccount[]>`
    SELECT email, password IS NOT NULL AS "hasPassword"
    FROM users
    WHERE id = ${userId} AND "deletedAt" IS NULL
    FOR UPDATE
  `;

  return account ?? null;
};

const holdAccount = async (
  tx: TxClient,
  { userId, budget }: Pick<ChangeAddressInput, "userId" | "budget">,
): Promise<HeldAccount> => {
  await budget.limitNextWait();
  await lockAccountLinks(tx, userId);
  await budget.limitNextWait(STATEMENTS_ON_LINKS);
  await holdLiveLinksInTx(tx, userId);
  await budget.limitNextWait();

  return findOrThrow(readUnderLock(tx, userId), "User");
};

export const changeAddressInTx = async (
  tx: TxClient,
  { userId, actorId, to, budget }: ChangeAddressInput,
): Promise<AddressChange | null> => {
  const { email: from, hasPassword } = await holdAccount(tx, { userId, budget });

  if (from === to) {
    return null;
  }

  await budget.limitNextWait();

  if ((await moveAddressInTx(tx, { userId, from, to, by: "ADMIN" })) !== "MOVED") {
    throw new ConflictError("User with this email already exists", { field: "email" });
  }

  await budget.limitNextWait(STATEMENTS_ON_LINKS);
  await endResetLinksInTx(tx, userId, new Date());
  await withdrawLinksInTx(tx, userId, { isCounted: false });

  if (hasPassword) {
    return { link: null };
  }

  await budget.limitNextWait();

  return { link: await iamInviteTokenApi.issueInTx(tx, { userId, createdByAdminId: actorId }) };
};
