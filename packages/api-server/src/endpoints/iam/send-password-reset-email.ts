import { passwordResetEmail } from "@repo/email";
import { baseEnv } from "@repo/env/base";

import { sendTransactionalEmail } from "../../infrastructure/email/email-sender";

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
  const query = language === undefined ? "" : `?lang=${encodeURIComponent(language)}`;
  const resetUrl = `${baseEnv.NEXT_PUBLIC_PLATFORM_URL}/reset-password/${input.plainToken}${query}`;

  await sendTransactionalEmail({
    template: passwordResetEmail,
    props: {
      resetUrl,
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
