import { deliverEmail, type DeliverEmailInput, type EmailDelivery } from "./email-delivery";

const MAX_WAIT_MS = 3_000;
const NOT_AWAITED: EmailDelivery = { kind: "FAILED", status: null, code: "not_awaited" };

export const deliverInRequest = async (input: DeliverEmailInput): Promise<EmailDelivery> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cut = new Promise<EmailDelivery>((resolve) => {
    timer = setTimeout(() => resolve(NOT_AWAITED), MAX_WAIT_MS);
  });

  try {
    return await Promise.race([deliverEmail(input), cut]);
  } finally {
    clearTimeout(timer);
  }
};
