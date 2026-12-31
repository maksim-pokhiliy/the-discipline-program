import { Heading, Section, Text } from "@react-email/components";

import { EmailButton } from "../components/email-button";
import { LinkFallback } from "../components/link-fallback";
import { formatKyivHour } from "../format";
import { defineEmail } from "../render";
import { greet, theme } from "../theme";

export type SubscriptionNotice = {
  subject: string;
  paragraphs: string[];
  profileUrl: string;
  programsUrl?: string;
  passwordLink?: { url: string; expiresInHours: number; expiresAt: Date };
  language?: string;
};

export const subscriptionNoticeEmail = defineEmail<SubscriptionNotice>({
  subject: ({ subject }) => subject,
  preview: ({ subject }) => subject,
  Body: ({ subject, paragraphs, profileUrl, passwordLink }) => (
    <Section>
      <Heading style={theme.heading}>{subject}</Heading>
      <Text style={theme.text}>{greet()}</Text>
      {paragraphs.map((paragraph) => (
        <Text key={paragraph} style={theme.text}>
          {paragraph}
        </Text>
      ))}
      <EmailButton href={passwordLink?.url ?? profileUrl}>
        {passwordLink ? "Set your password" : "Open your profile"}
      </EmailButton>
      <LinkFallback url={passwordLink?.url ?? profileUrl} />
      {passwordLink && (
        <Text style={theme.mutedText}>
          This link works for {passwordLink.expiresInHours} hours, until{" "}
          {formatKyivHour(passwordLink.expiresAt)}. If you ask for a new letter, this link stops
          working. If you did not expect this email, you can safely ignore it.
        </Text>
      )}
    </Section>
  ),
});
