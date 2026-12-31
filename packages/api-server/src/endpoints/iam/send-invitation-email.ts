import { invitationEmail } from "@repo/email";
import { baseEnv } from "@repo/env/base";

import { type EmailDelivery } from "../../infrastructure/email/email-delivery";
import {
  resolveEmailConfig,
  type ResolvedEmailConfig,
  sendTransactionalEmail,
} from "../../infrastructure/email/email-sender";

export const resolveInviteEmailConfig = (): ResolvedEmailConfig =>
  resolveEmailConfig({ required: true });

type SendInvitationEmailInput = {
  userId: string;
  recipientEmail: string;
  recipientName: string | null;
  plainToken: string;
  expiresInHours: number;
  language?: string;
};

export const inviteUrlOf = (_plainToken: string, _language?: string): string => {
  throw new Error("inviteUrlOf is not implemented");
};

export const linkHoursOf = (_expiresAt: Date): number => {
  throw new Error("linkHoursOf is not implemented");
};

export const deliverInvitationEmail = async (
  _input: SendInvitationEmailInput,
): Promise<EmailDelivery> => {
  throw new Error("deliverInvitationEmail is not implemented");
};

export const sendInvitationEmail = async (input: SendInvitationEmailInput): Promise<void> => {
  const { language } = input;
  const query = language === undefined ? "" : `?lang=${encodeURIComponent(language)}`;
  const inviteUrl = `${baseEnv.NEXT_PUBLIC_PLATFORM_URL}/invite/${input.plainToken}${query}`;

  await sendTransactionalEmail({
    template: invitationEmail,
    props: {
      inviteUrl,
      recipientName: input.recipientName,
      expiresInHours: input.expiresInHours,
      ...(language === undefined ? {} : { language }),
    },
    to: { email: input.recipientEmail },
    required: true,
    logKey: "invite.email",
    logCtx: { userId: input.userId },
  });
};
