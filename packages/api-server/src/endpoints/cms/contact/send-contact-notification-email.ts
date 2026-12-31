import { type ContactSubmissionItem } from "@repo/contracts/cms/contact";

type ContactNotification = Pick<
  ContactSubmissionItem,
  "id" | "name" | "contact" | "program" | "message"
>;

export const sendContactNotificationEmail = async (
  _submission: ContactNotification,
): Promise<void> => {
  throw new Error("sendContactNotificationEmail is not implemented");
};
