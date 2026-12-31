import { expect } from "vitest";

import type * as emailPackage from "@repo/email";
import type { SendEmailInput, SendEmailResult } from "@repo/email";

type EmailPackage = typeof emailPackage;
type ServiceConfig = Parameters<EmailPackage["createResendEmailService"]>[0];

export type MailAnswer =
  | "ACCEPTED"
  | "SILENCE"
  | { status: number | null; code: string; sentence: string }
  | { thrown: unknown };

export type HeardLetter = SendEmailInput & { address: string; answersTo: string | undefined };

export const MAIL_FROM = "noreply@example.com";
export const MAIL_REPLY_TO = "answers@example.com";
export const RESEND_SENTENCE = "The mailbox of this person is on the suppression list";

export const REFUSED: MailAnswer = {
  status: 422,
  code: "validation_error",
  sentence: RESEND_SENTENCE,
};

const heard: HeardLetter[] = [];
const waiting: { accept: () => void; fail: (error: unknown) => void }[] = [];

let answer: MailAnswer = "ACCEPTED";
let isConfigured = true;
let isRenderingBroken = false;

export const mail = {
  heard,
  take: (): HeardLetter[] => heard.splice(0),
  takeOne: (): HeardLetter => {
    const letters = heard.splice(0);
    const [letter] = letters;

    expect(letters, "the letters that went out").toHaveLength(1);

    if (letter === undefined) {
      throw new Error("no letter went out");
    }

    return letter;
  },
  answerWith: (next: MailAnswer): void => {
    answer = next;
  },
  takeConfigurationAway: (): void => {
    isConfigured = false;
  },
  breakRendering: (): void => {
    isRenderingBroken = true;
  },
  acceptLate: (): void => {
    for (const { accept } of waiting.splice(0)) {
      accept();
    }
  },
  failLate: (error: unknown): void => {
    for (const { fail } of waiting.splice(0)) {
      fail(error);
    }
  },
  untilHeard: async (operation: Promise<unknown>): Promise<void> => {
    let isOver = false;

    const markOver = (): void => {
      isOver = true;
    };

    operation.then(markOver, markOver);

    while (heard.length === 0 && !isOver) {
      await new Promise((resolve) => setImmediate(resolve));
    }
  },
  reset: (): void => {
    heard.splice(0);
    waiting.splice(0);
    answer = "ACCEPTED";
    isConfigured = true;
    isRenderingBroken = false;
  },
};

export const mailEnv = {
  emailEnv: {
    get RESEND_API_KEY(): string | undefined {
      return isConfigured ? "test-api-key" : undefined;
    },
    get EMAIL_FROM(): string | undefined {
      return isConfigured ? MAIL_FROM : undefined;
    },
    get EMAIL_REPLY_TO(): string | undefined {
      return isConfigured ? MAIL_REPLY_TO : undefined;
    },
  },
};

export const mailOver = <T extends Pick<EmailPackage, "EmailSendError" | "renderEmail">>(
  original: T,
): T & Pick<EmailPackage, "createResendEmailService"> => {
  const answerTo = async (): Promise<SendEmailResult> => {
    if (answer === "ACCEPTED") {
      return { id: `scripted-${String(heard.length)}` };
    }

    if (answer === "SILENCE") {
      return new Promise((resolve, reject) => {
        waiting.push({ accept: () => resolve({ id: "late" }), fail: reject });
      });
    }

    if ("thrown" in answer) {
      throw answer.thrown;
    }

    const { status, code, sentence } = answer;

    throw new original.EmailSendError(sentence, { status, code });
  };

  return {
    ...original,
    renderEmail: async (template, props) => {
      if (isRenderingBroken) {
        throw new Error(`The rendering of ${JSON.stringify(props)} is broken`);
      }

      return original.renderEmail(template, props);
    },
    createResendEmailService: ({ defaultReplyTo }: ServiceConfig) => ({
      send: (letter: SendEmailInput) => {
        heard.push({
          ...letter,
          address: [letter.to]
            .flat()
            .map(({ email }) => email)
            .join(),
          answersTo: (letter.replyTo ?? defaultReplyTo)?.email,
        });

        return answerTo();
      },
    }),
  };
};
