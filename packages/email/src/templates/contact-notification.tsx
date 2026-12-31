import { defineEmail } from "../render";

export type ContactNotificationEmailProps = {
  name: string | null;
  contact: string | null;
  program: string | null;
  message: string | null;
  recipientName?: string | null;
};

export const contactNotificationEmail = defineEmail<ContactNotificationEmailProps>({
  subject: () => {
    throw new Error("The subject of contactNotificationEmail is not implemented");
  },
  preview: () => {
    throw new Error("The preview of contactNotificationEmail is not implemented");
  },
  Body: () => {
    throw new Error("The body of contactNotificationEmail is not implemented");
  },
});
