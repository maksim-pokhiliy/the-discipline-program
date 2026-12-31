import { Heading, Section, Text } from "@react-email/components";

import { EmailButton } from "../components/email-button";
import { LinkFallback } from "../components/link-fallback";
import { defineEmail } from "../render";
import { greet, theme } from "../theme";

export type SubscriptionNotice = {
  subject: string;
  paragraphs: string[];
  profileUrl: string;
  passwordLink?: { url: string; expiresInHours: number; expiresAt: Date };
};

export const subscriptionNoticeEmail = defineEmail<SubscriptionNotice>({
  subject: ({ subject }) => subject,
  preview: ({ subject }) => subject,
  Body: ({ subject, paragraphs, profileUrl }) => (
    <Section>
      <Heading style={theme.heading}>{subject}</Heading>
      <Text style={theme.text}>{greet()}</Text>
      {paragraphs.map((paragraph) => (
        <Text key={paragraph} style={theme.text}>
          {paragraph}
        </Text>
      ))}
      <EmailButton href={profileUrl}>Open your profile</EmailButton>
      <LinkFallback url={profileUrl} />
    </Section>
  ),
});
