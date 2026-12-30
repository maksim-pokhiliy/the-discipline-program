export type EmailAddress = {
  email: string;
  name?: string;
};

export type SendEmailInput = {
  from: EmailAddress;
  to: EmailAddress | EmailAddress[];
  subject: string;
  html: string;
  text?: string;
  replyTo?: EmailAddress;
  idempotencyKey?: string;
};

export type SendEmailResult = {
  id: string;
};

export class EmailSendError extends Error {
  readonly status: number | null;
  readonly code: string;

  constructor(message: string, { status, code }: { status: number | null; code: string }) {
    super(message);
    this.name = "EmailSendError";
    this.status = status;
    this.code = code;
  }
}

export type EmailPort = {
  send(input: SendEmailInput): Promise<SendEmailResult>;
};
