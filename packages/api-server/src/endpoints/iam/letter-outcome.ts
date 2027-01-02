import { type LetterOutcome } from "@repo/contracts/iam/user";
import { logger } from "@repo/shared";

import { type EmailDelivery } from "../../infrastructure/email/email-delivery";

const NOT_CONFIGURED = { status: null, code: "NOT_CONFIGURED" };
const UNEXPECTED_FAILURE: EmailDelivery = {
  kind: "FAILED",
  status: null,
  code: "unexpected_error",
};

const settle = async (deliver: () => Promise<EmailDelivery>): Promise<EmailDelivery> => {
  try {
    return await deliver();
  } catch {
    return UNEXPECTED_FAILURE;
  }
};

export const tellLetterOutcome = async (
  deliver: () => Promise<EmailDelivery>,
  { event, userId }: { event: string; userId: string },
): Promise<LetterOutcome> => {
  const delivery = await settle(deliver);

  if (delivery.kind === "SENT") {
    return "SENT";
  }

  const { status, code } = delivery.kind === "FAILED" ? delivery : NOT_CONFIGURED;

  logger.error(event, { userId, status, code });

  return "NOT_CONFIRMED";
};
