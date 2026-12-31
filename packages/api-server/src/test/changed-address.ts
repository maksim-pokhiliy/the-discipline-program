import { type MobileLegacyIdentity, type User } from "@prisma/client";
import { expect } from "vitest";

import {
  type UpdateUserData,
  updateUserRequestSchema,
  type UpdateUserResponse,
} from "@repo/contracts/iam/user";

import { iamUserAdminApi } from "../endpoints/iam/users-admin";
import { sha256Hex } from "../utils";

import { type BillingFixtureIds } from "./billing-helpers";
import { cleanupRaw, createTestCoach } from "./helpers";
import {
  createAccount,
  createHolder,
  createLink,
  createResetLink,
  listLinksOf,
} from "./order-fixtures";

const MS_PER_HOUR = 3_600_000;

export const TIMED_OUT = {
  kind: "refused",
  statusCode: 503,
  message: "User operation timed out, please retry",
};

export const TAKEN = {
  kind: "refused",
  statusCode: 409,
  message: "User with this email already exists",
  details: { field: "email" },
};

export const changedTo = (
  email: string,
  letter: "SENT" | "NOT_DUE" | "NOT_CONFIRMED" = "SENT",
) => ({
  kind: "answered",
  answer: { email, letter },
});

export const changeUser = (
  adminId: string,
  userId: string,
  data: UpdateUserData,
): Promise<UpdateUserResponse> =>
  iamUserAdminApi.updateUser(adminId, userId, updateUserRequestSchema.parse(data));

export const createAdminOf = (ids: BillingFixtureIds): Promise<User> =>
  createHolder(ids, { role: "ADMIN", name: "Ada Admin" });

export const createWithoutPassword = (
  ids: BillingFixtureIds,
  overrides: Parameters<typeof createAccount>[1] = {},
): Promise<User> => createAccount(ids, { password: null, ...overrides });

export const createCoachOf = async (
  ids: BillingFixtureIds,
): Promise<{ user: User; coachId: string }> => {
  const { user, profile } = await createTestCoach();

  ids.planCreatorIds.push(user.id);

  return { user, coachId: profile.id };
};

export const readUser = (id: string): Promise<User> =>
  cleanupRaw.user.findUniqueOrThrow({ where: { id } });

export const inviteLinkTo = async (
  userId: string,
  kind: "live" | "used" | "expired",
  createdByAdminId: string | null = null,
): Promise<string> => {
  const now = Date.now();
  const { plainToken } = await createLink(userId, {
    createdAt: new Date(now - (kind === "expired" ? 100 * MS_PER_HOUR : MS_PER_HOUR)),
    createdByAdminId,
    consumedAt: kind === "used" ? new Date(now - MS_PER_HOUR / 2) : null,
  });

  return plainToken;
};

export const resetLinkTo = async (userId: string): Promise<string> => {
  const plainToken = `test-reset-${crypto.randomUUID()}`;
  const { id } = await createResetLink(userId, new Date());

  await cleanupRaw.passwordResetToken.update({
    where: { id },
    data: { tokenHash: sha256Hex(plainToken) },
  });

  return plainToken;
};

type PersonPicture = {
  user: User;
  links: Awaited<ReturnType<typeof listLinksOf>>;
  resetLinks: unknown[];
  coachIds: string[];
  hasAthleteProfile: boolean;
  coachProfile: unknown;
  identity: MobileLegacyIdentity | null;
};

export const pictureOf = async (userId: string): Promise<PersonPicture> => ({
  user: await readUser(userId),
  links: await listLinksOf(userId),
  resetLinks: await cleanupRaw.passwordResetToken.findMany({
    where: { userId },
    orderBy: { id: "asc" },
  }),
  coachIds: (
    await cleanupRaw.coachAthleteAssignment.findMany({
      where: { athleteId: userId },
      orderBy: { coachId: "asc" },
    })
  ).map(({ coachId }) => coachId),
  hasAthleteProfile: (await cleanupRaw.athleteProfile.count({ where: { userId } })) > 0,
  coachProfile: await cleanupRaw.coachProfile.findUnique({ where: { userId } }),
  identity: await cleanupRaw.mobileLegacyIdentity.findUnique({ where: { userId } }),
});

export const INVITE_LINK = /http:\/\/localhost:3002\/invite\/([\w-]+)(?:\?lang=([\w-]+))?/;

export const tokenInLetter = ({ text = "" }: { text?: string | undefined }): string => {
  expect(text, "the text of a letter with a link").toMatch(INVITE_LINK);

  return INVITE_LINK.exec(text)?.[1] ?? "";
};
