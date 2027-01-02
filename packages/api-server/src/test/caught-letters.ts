import type { SendEmailInput, SendEmailResult } from "@repo/email";

const caught: SendEmailInput[] = [];

export const EMAIL_ENV = {
  RESEND_API_KEY: "test-api-key",
  EMAIL_FROM: "noreply@example.com",
  EMAIL_REPLY_TO: undefined,
};

export const catchLetter = async (letter: SendEmailInput): Promise<SendEmailResult> => {
  caught.push(letter);

  return { id: `test-${caught.length}` };
};

export const takeLetters = (): SendEmailInput[] => caught.splice(0);

export const takeLetter = (): SendEmailInput => {
  const [letter, ...others] = takeLetters();

  if (letter === undefined || others.length > 0) {
    throw new Error(
      `one letter was awaited, and ${letter === undefined ? 0 : others.length + 1} left`,
    );
  }

  return letter;
};

export const languageIn = ({ html }: SendEmailInput): string | undefined =>
  /<html\b[^>]*\blang="([^"]*)"/.exec(html)?.[1];

export const addressIn = ({ text = "" }: SendEmailInput): string | undefined =>
  /http:\/\/localhost:3002\/\S+/.exec(text)?.[0];
