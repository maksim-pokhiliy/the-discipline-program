import { type DeliverEmailInput, type EmailDelivery } from "./email-delivery";

export const deliverInRequest = async (_input: DeliverEmailInput): Promise<EmailDelivery> => {
  throw new Error("deliverInRequest is not implemented");
};
