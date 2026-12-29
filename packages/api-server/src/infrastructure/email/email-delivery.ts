import { type RenderedEmail } from "@repo/email";

import { notImplemented } from "../../utils";

export type DeliverEmailInput = {
  to: { email: string };
  email: RenderedEmail;
  idempotencyKey: string;
};

export type EmailDelivery =
  | { kind: "SENT" }
  | { kind: "NOT_CONFIGURED" }
  | { kind: "FAILED"; status: number | null; code: string };

export const deliverEmail = async (_input: DeliverEmailInput): Promise<EmailDelivery> =>
  notImplemented("deliverEmail");
