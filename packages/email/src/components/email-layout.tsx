import { type ReactNode } from "react";

import {
  Body,
  Container,
  Font,
  Head,
  Hr,
  Html,
  Preview,
  Section,
  Text,
} from "@react-email/components";

import { emailFontStack, theme } from "../theme";
import { letterLanguageOf, letterSetOf } from "../words";

type EmailLayoutProps = {
  preview: string;
  language?: string | undefined;
  children: ReactNode;
};

export const EmailLayout = ({ preview, language, children }: EmailLayoutProps) => {
  const { layout } = letterSetOf(language).texts;

  return (
    <Html lang={letterLanguageOf(language)}>
      <Head>
        <Font
          fontFamily="-apple-system"
          fallbackFontFamily={["Helvetica", "Arial", "sans-serif"]}
        />
      </Head>
      <Preview>{preview}</Preview>
      <Body style={{ ...theme.body, fontFamily: emailFontStack }}>
        <Container style={theme.container}>
          <Hr style={theme.accentBar} />
          <Section style={theme.header}>
            <Text style={theme.wordmark}>{layout.wordmark}</Text>
          </Section>
          {children}
          <Hr style={theme.hr} />
          <Text style={theme.footer}>{layout.footer}</Text>
        </Container>
      </Body>
    </Html>
  );
};
