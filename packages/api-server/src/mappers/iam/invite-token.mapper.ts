import { type User as PrismaUser } from "@prisma/client";

import { type InviteToken } from "@repo/contracts/iam/invite-token";

export const mapToInviteToken = (
  { email }: Pick<PrismaUser, "email">,
  recipientName: string | null,
  expiresAt: Date,
): InviteToken => ({ email, recipientName, expiresAt });
