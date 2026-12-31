import { passwordResetEmail } from "@repo/email";

import { sendTransactionalEmail } from "../../infrastructure/email/email-sender";

import { platformUrlOf } from "./platform-url";

type SendPasswordResetEmailInput = {
  userId: string;
  recipientEmail: string;
  recipientName: string | null;
  plainToken: string;
  expiresInHours: number;
  language?: string;
};

export const sendPasswordResetEmail = async (input: SendPasswordResetEmailInput): Promise<void> => {
  const { language } = input;

  await sendTransactionalEmail({
    template: passwordResetEmail,
    props: {
      resetUrl: platformUrlOf(`/reset-password/${input.plainToken}`, language),
      recipientName: input.recipientName,
      expiresInHours: input.expiresInHours,
      ...(language === undefined ? {} : { language }),
    },
    to: { email: input.recipientEmail },
    required: true,
    logKey: "password_reset.email",
    logCtx: { userId: input.userId },
  });
};
