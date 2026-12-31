import { Heading, Section, Text } from "@react-email/components";

import { fillCounted } from "@repo/shared";

import { EmailButton } from "../components/email-button";
import { LinkFallback } from "../components/link-fallback";
import { formatKyivMoment, paragraphOf } from "../format";
import { defineEmail } from "../render";
import { greet, theme } from "../theme";
import { letterSetOf } from "../words";
import { type LetterSet } from "../words/en";

type PasswordLink = { url: string; expiresInHours: number; expiresAt: Date };

export type SubscriptionNotice = {
  subject: string;
  paragraphs: string[];
  profileUrl: string;
  programsUrl?: string;
  passwordLink?: PasswordLink;
  language?: string;
};

const buttonOf = (
  { passwordLink, programsUrl, profileUrl }: SubscriptionNotice,
  { buttons }: LetterSet["texts"],
): { href: string; label: string } => {
  if (passwordLink) {
    return { href: passwordLink.url, label: buttons.setPassword };
  }

  return programsUrl
    ? { href: programsUrl, label: buttons.seePrograms }
    : { href: profileUrl, label: buttons.openProfile };
};

const smallPrintOf = ({ expiresInHours, expiresAt }: PasswordLink, set: LetterSet): string => {
  const { layout, link } = set.texts;

  return paragraphOf(
    fillCounted(link.works, expiresInHours, set.format.tag, {
      moment: formatKyivMoment(expiresAt, set),
    }),
    link.stops,
    layout.notExpected,
  );
};

export const subscriptionNoticeEmail = defineEmail<SubscriptionNotice>({
  subject: ({ subject }) => subject,
  preview: ({ subject }) => subject,
  language: ({ language }) => language,
  Body: (notice) => {
    const { subject, paragraphs, passwordLink, language } = notice;
    const set = letterSetOf(language);
    const button = buttonOf(notice, set.texts);

    return (
      <Section>
        <Heading style={theme.heading}>{subject}</Heading>
        <Text style={theme.text}>{greet(null, set.texts.greeting)}</Text>
        {paragraphs.map((paragraph) => (
          <Text key={paragraph} style={theme.text}>
            {paragraph}
          </Text>
        ))}
        <EmailButton href={button.href}>{button.label}</EmailButton>
        <LinkFallback url={button.href} language={language} />
        {passwordLink && <Text style={theme.mutedText}>{smallPrintOf(passwordLink, set)}</Text>}
      </Section>
    );
  },
});
