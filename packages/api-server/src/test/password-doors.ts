import { iamInviteTokenApi } from "../endpoints/iam/invite-token";
import { iamPasswordResetApi } from "../endpoints/iam/password-reset";
import { sha256Hex } from "../utils";

import { type HeldTransaction, holdTransaction } from "./concurrency";
import { cleanupRaw } from "./helpers";
import { createLink, createResetLink } from "./order-fixtures";

const NEW_PASSWORD = "a new password 27";

export type PasswordDoor = "an invitation" | "a reset";

export const PASSWORD_DOORS: PasswordDoor[] = ["an invitation", "a reset"];

export type SetPassword = () => Promise<unknown>;

const byInvitation = async (userId: string): Promise<SetPassword> => {
  const { plainToken } = await createLink(userId, { createdAt: new Date() });

  return () => iamInviteTokenApi.consume(plainToken, { password: NEW_PASSWORD });
};

const byReset = async (userId: string): Promise<SetPassword> => {
  const plainToken = `test-reset-${crypto.randomUUID()}`;
  const { id } = await createResetLink(userId, new Date());

  await cleanupRaw.passwordResetToken.update({
    where: { id },
    data: { tokenHash: sha256Hex(plainToken) },
  });

  return () => iamPasswordResetApi.consume(plainToken, { password: NEW_PASSWORD });
};

export const openPasswordDoor = (door: PasswordDoor, userId: string): Promise<SetPassword> =>
  door === "an invitation" ? byInvitation(userId) : byReset(userId);

export const hasPassword = async (userId: string): Promise<boolean> => {
  const { password } = await cleanupRaw.user.findUniqueOrThrow({ where: { id: userId } });

  return password !== null;
};

export const holdRowOfAccount = (userId: string): Promise<HeldTransaction> =>
  holdTransaction(
    (tx) => tx.$executeRaw`SELECT 1 FROM users WHERE id = ${userId} FOR NO KEY UPDATE`,
  );
