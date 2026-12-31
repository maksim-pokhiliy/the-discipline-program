import { invitationEmail, type InvitationEmailProps, renderEmail } from "@repo/email";
import { baseEnv } from "@repo/env/base";

import { deliverInRequest } from "../../infrastructure/email/deliver-in-request";
import { type EmailDelivery } from "../../infrastructure/email/email-delivery";
import {
  resolveEmailConfig,
  type ResolvedEmailConfig,
  sendTransactionalEmail,
} from "../../infrastructure/email/email-sender";

import { hashPlainToken } from "./plain-token";

const MS_PER_HOUR = 3_600_000;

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

export const inviteUrlOf = (plainToken: string, language?: string): string => {
  const query = language === undefined ? "" : `?lang=${encodeURIComponent(language)}`;

  return `${baseEnv.NEXT_PUBLIC_PLATFORM_URL}/invite/${plainToken}${query}`;
};

export const linkHoursOf = (expiresAt: Date): number =>
  Math.max(1, Math.round((expiresAt.getTime() - Date.now()) / MS_PER_HOUR));

const propsOf = ({
  plainToken,
  recipientName,
  expiresInHours,
  language,
}: SendInvitationEmailInput): InvitationEmailProps => ({
  inviteUrl: inviteUrlOf(plainToken, language),
  recipientName,
  expiresInHours,
  ...(language === undefined ? {} : { language }),
});

export const deliverInvitationEmail = async (
  input: SendInvitationEmailInput,
): Promise<EmailDelivery> =>
  deliverInRequest({
    to: { email: input.recipientEmail },
    email: await renderEmail(invitationEmail, propsOf(input)),
    idempotencyKey: `invitation:${hashPlainToken(input.plainToken)}`,
  });

export const sendInvitationEmail = async (input: SendInvitationEmailInput): Promise<void> => {
  await sendTransactionalEmail({
    template: invitationEmail,
    props: propsOf(input),
    to: { email: input.recipientEmail },
    required: true,
    logKey: "invite.email",
    logCtx: { userId: input.userId },
  });
};
