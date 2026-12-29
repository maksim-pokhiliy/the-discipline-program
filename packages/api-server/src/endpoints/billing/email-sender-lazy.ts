import type { DeliverEmailInput, EmailDelivery } from "../../infrastructure/email/email-delivery";

export type SendBillingEmail = (input: DeliverEmailInput) => Promise<EmailDelivery>;

const loadDelivery = async (): Promise<SendBillingEmail | null> => {
  try {
    const { deliverEmail } = await import("../../infrastructure/email/email-delivery");

    return deliverEmail;
  } catch {
    return null;
  }
};

export const sendBillingEmail: SendBillingEmail = async (input) => {
  const deliver = await loadDelivery();

  return deliver === null ? { kind: "NOT_CONFIGURED" } : deliver(input);
};
