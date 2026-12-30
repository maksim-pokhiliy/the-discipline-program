import { after } from "next/server";

import { logger } from "@repo/shared";

export const afterAnswer = (task: () => Promise<unknown>): void => {
  try {
    after(task);
  } catch {
    logger.warn("billing.email.not_scheduled");
  }
};
