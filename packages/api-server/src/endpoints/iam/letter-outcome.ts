import { type LetterOutcome } from "@repo/contracts/iam/user";

import { type EmailDelivery } from "../../infrastructure/email/email-delivery";

export const tellLetterOutcome = async (
  _deliver: () => Promise<EmailDelivery>,
  _context: { event: string; userId: string },
): Promise<LetterOutcome> => {
  throw new Error("tellLetterOutcome is not implemented");
};
