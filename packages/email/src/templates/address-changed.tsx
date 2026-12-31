import { Heading, Section, Text } from "@react-email/components";

import { fillWords } from "@repo/shared";

import { EmailButton } from "../components/email-button";
import { LinkFallback } from "../components/link-fallback";
import { defineEmail } from "../render";
import { greet, theme } from "../theme";
import { letterSetOf } from "../words";

export type AddressChangedEmailProps = {
  address: string;
  signInUrl: string | null;
  recipientName?: string | null;
  language?: string;
};

export const addressChangedEmail = defineEmail<AddressChangedEmailProps>({
  subject: ({ language }) => letterSetOf(language).texts.changedAddress.subject,
  preview: ({ language }) => letterSetOf(language).texts.changedAddress.subject,
  language: ({ language }) => language,
  Body: ({ address, signInUrl, recipientName, language }) => {
    const { changedAddress, greeting, layout } = letterSetOf(language).texts;

    return (
      <Section style={theme.longWords}>
        <Heading style={theme.heading}>{changedAddress.subject}</Heading>
        <Text style={theme.text}>{greet(recipientName, greeting)}</Text>
        <Text style={theme.text}>{fillWords(changedAddress.changed, { email: address })}</Text>
        <Text style={theme.text}>{changedAddress.samePassword}</Text>
        {signInUrl === null ? null : (
          <>
            <Text style={theme.text}>{changedAddress.unknownPassword}</Text>
            <EmailButton href={signInUrl}>{changedAddress.signIn}</EmailButton>
            <LinkFallback url={signInUrl} language={language} />
          </>
        )}
        <Text style={theme.mutedText}>{layout.notExpected}</Text>
      </Section>
    );
  },
});
