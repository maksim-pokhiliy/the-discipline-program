import { Heading, Section, Text } from "@react-email/components";

import { fillCounted, fillWords } from "@repo/shared";

import { EmailButton } from "../components/email-button";
import { LinkFallback } from "../components/link-fallback";
import { paragraphOf } from "../format";
import { defineEmail } from "../render";
import { greet, theme } from "../theme";
import { letterSetOf } from "../words";

export type AddressLinkEmailProps = {
  inviteUrl: string;
  address: string;
  recipientName?: string | null;
  expiresInHours: number;
  language?: string;
};

export const addressLinkEmail = defineEmail<AddressLinkEmailProps>({
  subject: ({ language }) => letterSetOf(language).texts.changedAddress.subject,
  preview: ({ language }) => letterSetOf(language).texts.changedAddress.subject,
  language: ({ language }) => language,
  Body: ({ inviteUrl, address, recipientName, expiresInHours, language }) => {
    const { format, texts } = letterSetOf(language);

    return (
      <Section style={theme.longWords}>
        <Heading style={theme.heading}>{texts.changedAddress.subject}</Heading>
        <Text style={theme.text}>{greet(recipientName, texts.greeting)}</Text>
        <Text style={theme.text}>
          {fillWords(texts.changedAddress.changed, { email: address })}
        </Text>
        <Text style={theme.text}>{texts.lines.setPassword}</Text>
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
