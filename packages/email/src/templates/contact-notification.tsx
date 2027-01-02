import { Heading, Hr, Section, Text } from "@react-email/components";

import { InfoRow } from "../components/info-row";
import { LineBreaks } from "../components/line-breaks";
import { defineEmail } from "../render";
import { greet, theme } from "../theme";

const SUBJECT = "New message from the site";

export type ContactNotificationEmailProps = {
  name: string | null;
  contact: string | null;
  program: string | null;
  message: string | null;
  recipientName?: string | null;
};

const isFilled = (value: string | null): value is string => value !== null && value.trim() !== "";

export const contactNotificationEmail = defineEmail<ContactNotificationEmailProps>({
  subject: () => SUBJECT,
  preview: () => "A visitor wrote through the contact form.",
  Body: ({ name, contact, program, message, recipientName }) => (
    <Section style={theme.longWords}>
      <Heading style={theme.heading}>{SUBJECT}</Heading>
      <Text style={theme.text}>{greet(recipientName)}</Text>
      <Text style={theme.text}>
        A visitor sent a message through the contact form of the site. Answer them by the contact
        below: a reply to this email does not reach them.
      </Text>
      {isFilled(name) ? <InfoRow label="Name" value={name} /> : null}
      {isFilled(contact) ? <InfoRow label="Contact" value={contact} /> : null}
      {isFilled(program) ? <InfoRow label="Program" value={program} /> : null}
      {isFilled(message) ? (
        <>
          <Hr style={theme.hr} />
          <InfoRow label="Message" value={<LineBreaks text={message} />} />
        </>
      ) : null}
    </Section>
  ),
});
