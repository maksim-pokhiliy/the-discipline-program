import { type ContactSubmissionItem } from "@repo/contracts/cms/contact";
import { contactNotificationEmail, renderEmail } from "@repo/email";
import { logger } from "@repo/shared";

import { deliverInRequest } from "../../../infrastructure/email/deliver-in-request";

import { readHeadCoach } from "./head-coach-recipient";

type ContactNotification = Pick<
  ContactSubmissionItem,
  "id" | "name" | "contact" | "program" | "message"
>;

export const sendContactNotificationEmail = async ({
  id: submissionId,
  name,
  contact,
  program,
  message,
}: ContactNotification): Promise<void> => {
  const headCoach = await readHeadCoach();

  if (headCoach === null) {
    logger.info("contact.no_head_coach", { submissionId });

    return;
  }

  const delivery = await deliverInRequest({
    to: { email: headCoach.email },
    email: await renderEmail(contactNotificationEmail, {
      name,
      contact,
      program,
      message,
      recipientName: headCoach.name,
    }),
    idempotencyKey: `contact:${submissionId}`,
  });

  if (delivery.kind === "NOT_CONFIGURED") {
    logger.warn("contact.email_config_missing", { submissionId });
  }

  if (delivery.kind === "FAILED") {
    const { status, code } = delivery;

    logger.error("contact.email_send_failed", { submissionId, status, code });
  }
};
