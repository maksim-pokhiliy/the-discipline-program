import { notImplemented } from "../../utils";

import { type SendBillingEmail } from "./email-sender-lazy";
import { type ListResult, type RunBudget } from "./reconciliation";

export type EmailSendingDeps = {
  sendEmail: SendBillingEmail;
  now: () => Date;
};

export type OwedEmailsRequest = RunBudget & {
  limit: number;
  isFirstTryOnly: boolean;
};

export type BillingEmailDeps = {
  sendEmail: SendBillingEmail;
  now?: (() => Date) | undefined;
};

export type BillingEmailApi = {
  sendSoon(): Promise<void>;
};

export const sendOwedEmails = async (
  _deps: EmailSendingDeps,
  _request: OwedEmailsRequest,
): Promise<ListResult> => notImplemented("sendOwedEmails");

export const createBillingEmailApi = (_deps: BillingEmailDeps): BillingEmailApi => ({
  sendSoon: async () => notImplemented("billingEmailApi.sendSoon"),
});
