import { UserRole } from "@repo/contracts/iam/auth";
import { letterLanguageOf } from "@repo/email";
import { BadRequestError, ConflictError } from "@repo/errors";

import { resolveCoachId, verifyAthleteBelongsToCoach } from "../../../authz/guards";
import { prisma } from "../../../db/client";
import { type TxClient } from "../../../db/tx";
import { ROLE_MAP } from "../../../mappers/iam";
import { findOrThrow } from "../../../utils";
import { iamInviteTokenApi, lockAccountLinks } from "../../iam/invite-token";
import { recipientNameOf } from "../../iam/recipient-name";
import { resolveInviteEmailConfig, sendInvitationEmail } from "../../iam/send-invitation-email";

const MS_PER_HOUR = 3_600_000;

type Invitee = { id: string; email: string; recipientName: string | null; language: string };

const readInvitee = async (tx: TxClient, inviteeUserId: string): Promise<Invitee> => {
  const { id, email, name, role, password, isNameFromPurchase, locale } = await findOrThrow(
    tx.user.findUnique({
      where: { id: inviteeUserId, deletedAt: null },
      select: {
        id: true,
        email: true,
        name: true,
        role: true,
        password: true,
        isNameFromPurchase: true,
        locale: true,
      },
    }),
    "User",
  );

  if (ROLE_MAP[role] !== UserRole.ATHLETE) {
    throw new BadRequestError("User is not an athlete");
  }

  if (password !== null) {
    throw new ConflictError("User has already set a password — invite cannot be resent");
  }

  return {
    id,
    email,
    recipientName: recipientNameOf({ name, password, isNameFromPurchase }),
    language: letterLanguageOf(locale),
  };
};

export const resend = async (
  userId: string,
  inviteeUserId: string,
): Promise<{ expiresAt: Date }> => {
  const coachId = await resolveCoachId(userId);

  await verifyAthleteBelongsToCoach(inviteeUserId, coachId);

  const { invitee, plainToken, expiresAt } = await prisma.$transaction(async (tx) => {
    await lockAccountLinks(tx, inviteeUserId);

    const recipient = await readInvitee(tx, inviteeUserId);

    resolveInviteEmailConfig();

    const issued = await iamInviteTokenApi.issueWithinLimitInTx(tx, {
      userId: recipient.id,
      createdByAdminId: userId,
    });

    return { invitee: recipient, ...issued };
  });

  const expiresInHours = Math.max(1, Math.round((expiresAt.getTime() - Date.now()) / MS_PER_HOUR));

  await sendInvitationEmail({
    userId: invitee.id,
    recipientEmail: invitee.email,
    recipientName: invitee.recipientName,
    plainToken,
    expiresInHours,
    language: invitee.language,
  });

  return { expiresAt };
};
