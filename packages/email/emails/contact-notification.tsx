import { EmailLayout } from "../src/components/email-layout";
import {
  contactNotificationEmail,
  type ContactNotificationEmailProps,
} from "../src/templates/contact-notification";

const exampleProps: ContactNotificationEmailProps = {
  name: "Alex",
  contact: "alex@example.com",
  program: "strength-base",
  message: "I bought the program yesterday.\n\nThe letter never came. Can you check my address?",
  recipientName: "Coach",
};

const ContactNotificationPreview = () => (
  <EmailLayout preview={contactNotificationEmail.preview(exampleProps)}>
    {contactNotificationEmail.Body(exampleProps)}
  </EmailLayout>
);

export default ContactNotificationPreview;
