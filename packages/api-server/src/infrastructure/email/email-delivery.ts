import { EmailSendError, type RenderedEmail } from "@repo/email";

import { getEmailService, resolveEmailConfig } from "./email-sender";

const UNEXPECTED_FAILURE = { status: null, code: "unexpected_error" };

export type DeliverEmailInput = {
  to: { email: string };
  email: RenderedEmail;
  idempotencyKey: string;
};

export type EmailDelivery =
  | { kind: "SENT" }
  | { kind: "NOT_CONFIGURED" }
  | { kind: "FAILED"; status: number | null; code: string };

export const deliverEmail = async (input: DeliverEmailInput): Promise<EmailDelivery> => {
  const config = resolveEmailConfig({ required: false });

  if (config === null) {
    return { kind: "NOT_CONFIGURED" };
  }

  try {
    await getEmailService(config).send({
      ...input.email,
      from: config.from,
      to: input.to,
      idempotencyKey: input.idempotencyKey,
    });

    return { kind: "SENT" };
  } catch (error) {
    const { status, code } = error instanceof EmailSendError ? error : UNEXPECTED_FAILURE;

    return { kind: "FAILED", status, code };
  }
};
