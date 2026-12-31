import {
  type ContactSubmissionItem,
  type CreateContactSubmission,
} from "@repo/contracts/cms/contact";
import { logger } from "@repo/shared";

import { prisma } from "../../../db/client";
import { mapToContact } from "../../../mappers/cms";

import { sendContactNotificationEmail } from "./send-contact-notification-email";

export const cmsContactInboundApi = {
  createSubmission: async (data: CreateContactSubmission): Promise<ContactSubmissionItem> => {
    const submission = await prisma.marketingContactSubmission.create({
      data: {
        name: data.name,
        contact: data.contact,
        message: data.message,
        ...(data.program !== undefined && { program: data.program }),
      },
    });

    const item = mapToContact(submission);

    try {
      await sendContactNotificationEmail(item);
    } catch {
      logger.error("contact.notify_failed", { submissionId: item.id, code: "unexpected_error" });
    }

    return item;
  },
};
