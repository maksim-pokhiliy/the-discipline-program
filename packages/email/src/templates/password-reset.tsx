import { Heading, Section, Text } from "@react-email/components";

import { fillCounted } from "@repo/shared";

import { EmailButton } from "../components/email-button";
import { LinkFallback } from "../components/link-fallback";
import { paragraphOf } from "../format";
import { defineEmail } from "../render";
import { greet, theme } from "../theme";
import { letterSetOf } from "../words";

export type PasswordResetEmailProps = {
  resetUrl: string;
  recipientName?: string | null;
  expiresInHours: number;
  language?: string;
};

export const passwordResetEmail = defineEmail<PasswordResetEmailProps>({
  subject: ({ language }) => letterSetOf(language).texts.reset.subject,
  preview: ({ language }) => letterSetOf(language).texts.reset.subject,
  language: ({ language }) => language,
  Body: ({ resetUrl, recipientName, expiresInHours, language }) => {
    const { format, texts } = letterSetOf(language);

    return (
      <Section>
        <Heading style={theme.heading}>{texts.reset.subject}</Heading>
        <Text style={theme.text}>{greet(recipientName, texts.greeting)}</Text>
        <Text style={theme.text}>{texts.reset.text}</Text>
        <EmailButton href={resetUrl}>{texts.reset.button}</EmailButton>
        <LinkFallback url={resetUrl} language={language} />
        <Text style={theme.mutedText}>
          {paragraphOf(
            fillCounted(texts.reset.expires, expiresInHours, format.tag),
            texts.reset.notAsked,
          )}
        </Text>
      </Section>
    );
  },
});
