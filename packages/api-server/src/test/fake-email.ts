import { type SendBillingEmail } from "../endpoints/billing/email-sender-lazy";
import { type DeliverEmailInput, type EmailDelivery } from "../infrastructure/email/email-delivery";

export type EmailAnswer =
  | EmailDelivery
  | ((input: DeliverEmailInput) => EmailDelivery | Promise<EmailDelivery>);

export type FakeEmail = {
  sendEmail: SendBillingEmail;
  sent: DeliverEmailInput[];
  answerNext: (...answers: EmailAnswer[]) => void;
  answerAlways: (answer: EmailAnswer) => void;
};

export const SENT: EmailDelivery = { kind: "SENT" };
export const NOT_CONFIGURED: EmailDelivery = { kind: "NOT_CONFIGURED" };

export const failedWith = (status: number | null, code: string): EmailDelivery => ({
  kind: "FAILED",
  status,
  code,
});

export const createFakeEmail = (): FakeEmail => {
  const sent: DeliverEmailInput[] = [];
  const next: EmailAnswer[] = [];
  let always: EmailAnswer = SENT;

  return {
    sent,
    sendEmail: async (input) => {
      sent.push(input);

      const answer = next.shift() ?? always;

      return typeof answer === "function" ? answer(input) : answer;
    },
    answerNext: (...answers) => {
      next.push(...answers);
    },
    answerAlways: (answer) => {
      always = answer;
    },
  };
};
