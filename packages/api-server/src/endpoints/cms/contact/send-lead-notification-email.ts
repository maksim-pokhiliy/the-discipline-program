import { leadNotificationEmail } from "@repo/email";
import { logger } from "@repo/shared";

import {
  resolveEmailConfig,
  type ResolvedEmailConfig,
  sendTransactionalEmail,
} from "../../../infrastructure/email/email-sender";

import { readHeadCoach } from "./head-coach-recipient";

type SendLeadNotificationEmailInput = {
  program: string;
  contact: string;
  message?: string | undefined;
  name?: string | null | undefined;
};

export const resolveLeadEmailConfig = (): ResolvedEmailConfig | null =>
  resolveEmailConfig({ required: false });

export const sendLeadNotificationEmail = async (
  input: SendLeadNotificationEmailInput,
): Promise<void> => {
  const headCoach = await readHeadCoach();

  if (headCoach === null) {
    logger.info("lead.no_head_coach", { program: input.program });

    return;
  }

  await sendTransactionalEmail({
    template: leadNotificationEmail,
    props: {
      program: input.program,
      contact: input.contact,
      recipientName: headCoach.name,
      ...(input.message !== undefined && { message: input.message }),
    },
    to: { email: headCoach.email },
    required: false,
    logKey: "lead.email",
    logCtx: { program: input.program },
  });
};
