import { type User } from "@prisma/client";

import { type BillingFixtureIds } from "./billing-helpers";
import { cleanupRaw, createTestAssignment, createTestCoach } from "./helpers";
import { createAccount, createOrderStand, type OrderStand } from "./order-fixtures";
import { buyAsStranger } from "./order-flows";

export const TYPED_NAME = "Zoreslava Typed";

export type OpenedAccount = { stand: OrderStand; account: User; secret: string };

export const openAccountByOrder = async (
  ids: BillingFixtureIds,
  overrides: Parameters<typeof buyAsStranger>[1] = {},
): Promise<OpenedAccount> => {
  const stand = await createOrderStand(ids);
  const { account, secret } = await buyAsStranger(stand, { name: TYPED_NAME, ...overrides });

  await cleanupRaw.userInviteToken.deleteMany({ where: { userId: account.id } });

  return { stand, account, secret };
};

export const inviteByCoach = (
  ids: BillingFixtureIds,
  overrides: Parameters<typeof createAccount>[1] = {},
): Promise<User> => createAccount(ids, { name: TYPED_NAME, password: null, ...overrides });

export const createCoach = async (ids: BillingFixtureIds, athleteId?: string): Promise<User> => {
  const { user, profile } = await createTestCoach();

  ids.planCreatorIds.push(user.id);

  if (athleteId !== undefined) {
    await createTestAssignment(profile.id, athleteId);
  }

  return user;
};

export const createAdmin = async (ids: BillingFixtureIds): Promise<User> => {
  const admin = await createAccount(ids, { role: "ADMIN" });

  return admin;
};
