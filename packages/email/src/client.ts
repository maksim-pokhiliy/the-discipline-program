import { type ErrorResponse, Resend } from "resend";

import {
  type EmailAddress,
  type EmailPort,
  EmailSendError,
  type SendEmailInput,
  type SendEmailResult,
} from "./port";

export type ResendEmailServiceConfig = {
  apiKey: string;
  defaultFrom?: EmailAddress;
  defaultReplyTo?: EmailAddress;
};

const EMAIL_TIMEOUT_MS = 10_000;
const TIMEOUT_CODE = "timeout";
const UNKNOWN_ERROR_CODE = "unknown_error";
const MALFORMED_KEY_CODE = "invalid_api_key";
const MALFORMED_KEY_REPLY = {
  statusCode: 400,
  name: "validation_error",
  message: "API key is invalid",
} satisfies ErrorResponse;

const formatAddress = (address: EmailAddress): string =>
  address.name ? `${address.name} <${address.email}>` : address.email;

const formatRecipients = (to: EmailAddress | EmailAddress[]): string | string[] =>
  Array.isArray(to) ? to.map(formatAddress) : formatAddress(to);

const isMalformedKey = ({ statusCode, name, message }: ErrorResponse): boolean =>
  statusCode === MALFORMED_KEY_REPLY.statusCode &&
  name === MALFORMED_KEY_REPLY.name &&
  message === MALFORMED_KEY_REPLY.message;

const codeOf = (error: ErrorResponse | null): string =>
  error !== null && isMalformedKey(error)
    ? MALFORMED_KEY_CODE
    : (error?.name ?? UNKNOWN_ERROR_CODE);

const withTimeout = async <T>(operation: Promise<T>, timeoutMs: number): Promise<T> => {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(
      () =>
        reject(
          new EmailSendError(`Resend send timed out after ${timeoutMs}ms`, {
            status: null,
            code: TIMEOUT_CODE,
          }),
        ),
      timeoutMs,
    );
  });

  try {
    return await Promise.race([operation, timeout]);
  } finally {
    clearTimeout(timeoutId);
  }
};

export const createResendEmailService = (config: ResendEmailServiceConfig): EmailPort => {
  const client = new Resend(config.apiKey);

  return {
    async send(input: SendEmailInput): Promise<SendEmailResult> {
      const from = input.from ?? config.defaultFrom;

      if (!from) {
        throw new Error("createResendEmailService: missing `from` address");
      }

      const replyTo = input.replyTo ?? config.defaultReplyTo;

      const response = await withTimeout(
        client.emails.send(
          {
            from: formatAddress(from),
            to: formatRecipients(input.to),
            subject: input.subject,
            html: input.html,
            ...(input.text !== undefined && { text: input.text }),
            ...(replyTo && { replyTo: formatAddress(replyTo) }),
          },
          input.idempotencyKey === undefined ? undefined : { idempotencyKey: input.idempotencyKey },
        ),
        EMAIL_TIMEOUT_MS,
      );

      if (response.error || !response.data) {
        const reason = response.error?.message ?? "unknown error";

        throw new EmailSendError(`Resend send failed: ${reason}`, {
          status: response.error?.statusCode ?? null,
          code: codeOf(response.error),
        });
      }

      return { id: response.data.id };
    },
  };
};
