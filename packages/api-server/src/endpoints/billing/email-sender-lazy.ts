import type { DeliverEmailInput, EmailDelivery } from "../../infrastructure/email/email-delivery";
import { notImplemented } from "../../utils";

export type SendBillingEmail = (input: DeliverEmailInput) => Promise<EmailDelivery>;

export const sendBillingEmail: SendBillingEmail = async () => notImplemented("sendBillingEmail");
