import { type User as PrismaUser } from "@prisma/client";

import { UserRole } from "@repo/contracts/iam/auth";
import { type UpdateUserData, type UpdateUserResponse } from "@repo/contracts/iam/user";
import { BadRequestError, ConflictError, ForbiddenError } from "@repo/errors";
import { logger } from "@repo/shared";

import { prisma } from "../../db/client";
import { type TxClient } from "../../db/tx";
import { mapToUser, ROLE_MAP, ROLE_TO_PRISMA_MAP } from "../../mappers/iam";
import { handlePrismaError } from "../../utils";

import { type AddressChange, changeAddressInTx } from "./address-change";
import { assertCoachesExist } from "./assignment-sync";
import { tellLetterOutcome } from "./letter-outcome";
import { startLockBudget } from "./lock-budget";
import { deliverChangedAddressEmail } from "./send-changed-address-email";
import {
  applyRoleEnter,
  applyRoleExit,
  assertNotLastAdminDemotion,
} from "./users-admin-role-lifecycle";

const MAX_LOCK_WAIT_MS = 700;
const MOST_STATEMENTS_OF_ROLE_EXIT = 3;
const MOST_STATEMENTS_OF_ROLE_ENTER = 4;

const dedupe = <T>(xs: T[]): T[] => Array.from(new Set(xs));

type UpdatePlan = {
  currentRole: UserRole;
  newRole: UserRole;
  roleChanged: boolean;
  isDemotionFromAdmin: boolean;
  updateData: UserUpdatePayload;
};

type UserUpdatePayload = {
  name?: string | null;
  role?: (typeof ROLE_TO_PRISMA_MAP)[UserRole];
  timezone?: string;
  tokenVersion?: { increment: number };
};

const buildUpdatePayload = (data: UpdateUserData, roleChanged: boolean): UserUpdatePayload => {
  const updateData: UserUpdatePayload = {};

  if (data.name !== undefined) {
    updateData.name = data.name;
  }

  if (data.role !== undefined) {
    updateData.role = ROLE_TO_PRISMA_MAP[data.role];
  }

  if (data.timezone !== undefined) {
    updateData.timezone = data.timezone;
  }

  if (roleChanged) {
    updateData.tokenVersion = { increment: 1 };
  }

  return updateData;
};

const planUpdate = (existing: PrismaUser, data: UpdateUserData): UpdatePlan => {
  const currentRole = ROLE_MAP[existing.role];
  const roleChanged = data.role !== undefined && data.role !== currentRole;
  const isDemotionFromAdmin =
    data.role !== undefined && currentRole === UserRole.ADMIN && data.role !== UserRole.ADMIN;
  const newRole: UserRole = data.role ?? currentRole;

  return {
    currentRole,
    newRole,
    roleChanged,
    isDemotionFromAdmin,
    updateData: buildUpdatePayload(data, roleChanged),
  };
};

const assertHeadCoachUnique = async (id: string, newRole: UserRole): Promise<void> => {
  if (newRole !== UserRole.HEAD_COACH) {
    return;
  }

  const existingHC = await prisma.user.findFirst({
    where: { role: ROLE_TO_PRISMA_MAP[UserRole.HEAD_COACH] },
  });

  if (existingHC && existingHC.id !== id) {
    throw new ConflictError("A HEAD_COACH already exists", { existingId: existingHC.id });
  }
};

const validateUpdate = (
  actorId: string,
  id: string,
  data: UpdateUserData,
  plan: UpdatePlan,
): void => {
  if (plan.isDemotionFromAdmin && actorId === id) {
    throw new ForbiddenError("Cannot demote yourself from admin");
  }

  if (
    data.coachIds !== undefined &&
    data.coachIds.length > 0 &&
    plan.newRole !== UserRole.ATHLETE
  ) {
    throw new BadRequestError("coach assignments are valid only for ATHLETE role");
  }
};

const askedAddressOf = (
  { email: present }: Pick<PrismaUser, "email">,
  { email: asked }: UpdateUserData,
): string | null => (asked === undefined || asked === present ? null : asked);

type UpdateRequest = {
  actorId: string;
  id: string;
  data: UpdateUserData;
  plan: UpdatePlan;
  askedAddress: string | null;
};

type AppliedUpdate = { account: PrismaUser; change: AddressChange | null };

const applyInTx = async (
  tx: TxClient,
  { actorId, id, data, plan, askedAddress }: UpdateRequest,
): Promise<AppliedUpdate> => {
  const asked =
    askedAddress === null
      ? null
      : { to: askedAddress, budget: startLockBudget(tx, MAX_LOCK_WAIT_MS) };

  if (plan.isDemotionFromAdmin) {
    await asked?.budget.limitNextWait();
    await assertNotLastAdminDemotion(tx);
  }

  if (data.coachIds !== undefined && data.coachIds.length > 0) {
    await assertCoachesExist(tx, dedupe(data.coachIds));
  }

  const change =
    asked === null ? null : await changeAddressInTx(tx, { userId: id, actorId, ...asked });

  await asked?.budget.liftStatementLimit();

  const account = await tx.user.update({
    where: { id },
    data: plan.updateData,
  });

  if (plan.roleChanged) {
    await asked?.budget.limitNextWait(MOST_STATEMENTS_OF_ROLE_EXIT);
    await applyRoleExit(tx, id, plan.currentRole);
  }

  await asked?.budget.limitNextWait(MOST_STATEMENTS_OF_ROLE_ENTER);
  await applyRoleEnter(tx, id, plan.newRole, data.coachIds);

  return { account, change };
};

const applyUpdate = async (request: UpdateRequest): Promise<AppliedUpdate> => {
  try {
    return await prisma.$transaction((tx) => applyInTx(tx, request));
  } catch (error) {
    return handlePrismaError(error, {
      entity: "User",
      hasStatementBudget: request.askedAddress !== null,
    });
  }
};

const tellAboutChange = async (
  actorId: string,
  { account, change }: AppliedUpdate,
): Promise<UpdateUserResponse["letter"]> => {
  if (change === null) {
    return "NOT_DUE";
  }

  const { id: userId } = account;

  logger.info("user.email_changed", { actorId, userId });

  return tellLetterOutcome(() => deliverChangedAddressEmail({ account, link: change.link }), {
    event: "user.address_letter_failed",
    userId,
  });
};

export const updateUserImpl = async (
  existing: PrismaUser,
  actorId: string,
  id: string,
  data: UpdateUserData,
): Promise<UpdateUserResponse> => {
  const plan = planUpdate(existing, data);

  validateUpdate(actorId, id, data, plan);
  await assertHeadCoachUnique(id, plan.newRole);

  const askedAddress = askedAddressOf(existing, data);
  const applied = await applyUpdate({ actorId, id, data, plan, askedAddress });

  return { ...mapToUser(applied.account), letter: await tellAboutChange(actorId, applied) };
};
