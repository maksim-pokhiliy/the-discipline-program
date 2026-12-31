import { type UserInviteToken } from "@prisma/client";

import { ROLE_HOMES, type UserRole } from "@repo/contracts/iam/auth";
import { type ConsumeInviteResponse, type InviteToken } from "@repo/contracts/iam/invite-token";
import { baseEnv } from "@repo/env/base";
import { GoneError, TooManyRequestsError } from "@repo/errors";
import { logger } from "@repo/shared";

import { prisma } from "../../db/client";
import { type TxClient } from "../../db/tx";
import { mapToInviteToken, ROLE_MAP } from "../../mappers/iam";

import { MOVED_LINK_MARK } from "./account-by-email";
import { iamAuthService } from "./auth-service";
import { generatePlainToken, hashPlainToken } from "./plain-token";
import { recipientNameOf } from "./recipient-name";

const MS_PER_HOUR = 3_600_000;
const LIMIT_WINDOW_MS = 24 * MS_PER_HOUR;
const MAX_LINKS_PER_WINDOW = 3;
const MAX_LINKS_KEEPING_LAST = 2;
const GENERIC_GONE_MESSAGE = "This invite link is no longer valid";

type IssueInviteTokenInput = {
  userId: string;
  createdByAdminId: string | null;
  ttlHours?: number;
  plainToken?: string;
  now?: Date;
};

type IssueWithinLimitInput = IssueInviteTokenInput & { keepsLastLink?: boolean };

type IssueInviteTokenResult = {
  plainToken: string;
  expiresAt: Date;
};

type InvalidationReason = "NOT_FOUND" | "CONSUMED" | "EXPIRED" | "DELETED_USER";

type ConsumeInviteInput = {
  password: string;
  timezone?: string;
};

const resolveTtlHours = (ttlHours?: number): number => ttlHours ?? baseEnv.INVITE_TOKEN_TTL_HOURS;

const checkTokenValidity = (row: UserInviteToken | null, now: Date): InvalidationReason | null => {
  if (!row) {
    return "NOT_FOUND";
  }

  if (row.consumedAt !== null) {
    return "CONSUMED";
  }

  if (row.expiresAt.getTime() <= now.getTime()) {
    return "EXPIRED";
  }

  return null;
};

const throwGenericGone = (reason: InvalidationReason, context: Record<string, unknown>): never => {
  logger.warn("invite.validate_failed", { reason, ...context });

  throw new GoneError(GENERIC_GONE_MESSAGE);
};

const resolveRedirectTo = (role: UserRole): string => ROLE_HOMES[role];

export const lockAccountLinks = async (
  tx: Pick<TxClient, "$executeRaw">,
  userId: string,
): Promise<void> => {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`resend:${userId}`}))`;
};

const issueInTx = async (
  tx: TxClient,
  {
    userId,
    createdByAdminId,
    ttlHours,
    plainToken = generatePlainToken(),
    now = new Date(),
  }: IssueInviteTokenInput,
): Promise<IssueInviteTokenResult> => {
  const expiresAt = new Date(now.getTime() + resolveTtlHours(ttlHours) * MS_PER_HOUR);

  await tx.userInviteToken.updateMany({
    where: { userId, consumedAt: null },
    data: { consumedAt: now },
  });

  await tx.userInviteToken.create({
    data: {
      userId,
      tokenHash: hashPlainToken(plainToken),
      expiresAt,
      createdByAdminId,
      createdAt: now,
    },
  });

  return { plainToken, expiresAt };
};

const issueWithinLimitInTx = async (
  tx: TxClient,
  { keepsLastLink = false, ...input }: IssueWithinLimitInput,
): Promise<IssueInviteTokenResult> => {
  await lockAccountLinks(tx, input.userId);

  const now = input.now ?? new Date();
  const recentLinkCount = await tx.userInviteToken.count({
    where: {
      userId: input.userId,
      createdAt: { gte: new Date(now.getTime() - LIMIT_WINDOW_MS) },
      NOT: { tokenHash: { startsWith: MOVED_LINK_MARK } },
    },
  });

  if (recentLinkCount >= (keepsLastLink ? MAX_LINKS_KEEPING_LAST : MAX_LINKS_PER_WINDOW)) {
    throw new TooManyRequestsError("Too many resends in 24 hours");
  }

  return issueInTx(tx, { ...input, now });
};

export const iamInviteTokenApi = {
  issue: async (input: IssueInviteTokenInput): Promise<IssueInviteTokenResult> =>
    prisma.$transaction((tx) => issueInTx(tx, input)),

  issueInTx,

  issueWithinLimitInTx,

  canAskForLetter: async (plainToken: string): Promise<boolean> => {
    const row = await prisma.userInviteToken.findUnique({
      where: { tokenHash: hashPlainToken(plainToken) },
    });

    if (row === null || checkTokenValidity(row, new Date()) === null) {
      return false;
    }

    const buyer = await prisma.user.findFirst({
      where: {
        id: row.userId,
        password: null,
        inviteTokensReceived: { some: { createdByAdminId: null } },
      },
      select: { id: true },
    });

    return buyer !== null;
  },

  validate: async (plainToken: string): Promise<InviteToken> => {
    const tokenHash = hashPlainToken(plainToken);

    const row = await prisma.userInviteToken.findUnique({ where: { tokenHash } });

    const reason = checkTokenValidity(row, new Date());

    if (reason !== null || row === null) {
      return throwGenericGone(reason ?? "NOT_FOUND", { tokenId: row?.id });
    }

    const user = await prisma.user.findUnique({ where: { id: row.userId } });

    if (!user || user.deletedAt !== null) {
      return throwGenericGone(user ? "DELETED_USER" : "NOT_FOUND", { tokenId: row.id });
    }

    return mapToInviteToken(user, recipientNameOf(user), row.expiresAt);
  },

  consume: async (
    plainToken: string,
    input: ConsumeInviteInput,
  ): Promise<ConsumeInviteResponse> => {
    const tokenHash = hashPlainToken(plainToken);
    const passwordHash = await iamAuthService.hashPassword(input.password);

    return prisma.$transaction(async (tx) => {
      const consumed = await tx.userInviteToken.updateMany({
        where: {
          tokenHash,
          consumedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { consumedAt: new Date() },
      });

      if (consumed.count === 0) {
        return throwGenericGone("NOT_FOUND", { tokenHashPrefix: tokenHash.slice(0, 12) });
      }

      const row = await tx.userInviteToken.findUnique({ where: { tokenHash } });

      if (!row) {
        return throwGenericGone("NOT_FOUND", { tokenHashPrefix: tokenHash.slice(0, 12) });
      }

      const user = await tx.user.findUnique({ where: { id: row.userId } });

      if (!user || user.deletedAt !== null) {
        return throwGenericGone(user ? "DELETED_USER" : "NOT_FOUND", { tokenId: row.id });
      }

      const userUpdateData: {
        password: string;
        emailVerified: Date;
        tokenVersion: { increment: number };
        timezone?: string;
      } = {
        password: passwordHash,
        emailVerified: new Date(),
        tokenVersion: { increment: 1 },
      };

      if (input.timezone !== undefined) {
        userUpdateData.timezone = input.timezone;
      }

      await tx.user.update({
        where: { id: user.id },
        data: userUpdateData,
      });

      logger.info("invite.consumed", { userId: user.id, tokenId: row.id });

      return {
        email: user.email,
        redirectTo: resolveRedirectTo(ROLE_MAP[user.role]),
      };
    });
  },
};
