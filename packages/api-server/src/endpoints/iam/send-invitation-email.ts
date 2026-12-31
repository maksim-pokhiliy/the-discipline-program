import { invitationEmail, type InvitationEmailProps, renderEmail } from "@repo/email";

import { deliverInRequest } from "../../infrastructure/email/deliver-in-request";
import { type EmailDelivery } from "../../infrastructure/email/email-delivery";
import {
  resolveEmailConfig,
  type ResolvedEmailConfig,
  sendTransactionalEmail,
} from "../../infrastructure/email/email-sender";

import { hashPlainToken } from "./plain-token";
import { platformUrlOf } from "./platform-url";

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

export const inviteUrlOf = (plainToken: string, language?: string): string =>
  platformUrlOf(`/invite/${plainToken}`, language);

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
