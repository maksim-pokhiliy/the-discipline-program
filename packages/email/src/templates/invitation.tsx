import { Heading, Section, Text } from "@react-email/components";

import { fillCounted } from "@repo/shared";

import { EmailButton } from "../components/email-button";
import { LinkFallback } from "../components/link-fallback";
import { paragraphOf } from "../format";
import { defineEmail } from "../render";
import { greet, theme } from "../theme";
import { letterSetOf } from "../words";

export type InvitationEmailProps = {
  inviteUrl: string;
  recipientName?: string | null;
  expiresInHours: number;
  language?: string;
};

export const invitationEmail = defineEmail<InvitationEmailProps>({
  subject: ({ language }) => letterSetOf(language).texts.invitation.subject,
  preview: ({ language }) => letterSetOf(language).texts.invitation.preview,
  language: ({ language }) => language,
  Body: ({ inviteUrl, recipientName, expiresInHours, language }) => {
    const { format, texts } = letterSetOf(language);

    return (
      <Section>
        <Heading style={theme.heading}>{texts.invitation.subject}</Heading>
        <Text style={theme.text}>{greet(recipientName, texts.greeting)}</Text>
        <Text style={theme.text}>{texts.invitation.text}</Text>
        <EmailButton href={inviteUrl}>{texts.invitation.button}</EmailButton>
        <LinkFallback url={inviteUrl} language={language} />
        <Text style={theme.mutedText}>
          {paragraphOf(
            fillCounted(texts.invitation.expires, expiresInHours, format.tag),
            texts.layout.notExpected,
          )}
        </Text>
      </Section>
    );
  },
});
