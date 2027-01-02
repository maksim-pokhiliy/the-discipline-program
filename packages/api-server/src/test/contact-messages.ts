import { type User } from "@prisma/client";

import { type CreateContactSubmission } from "@repo/contracts/cms/contact";

import {
  type HeadCoachSlot,
  releaseHeadCoachSlotAfter,
  takeHeadCoachSlot,
} from "./head-coach-slot";
import { cleanupRaw, createTestUser } from "./helpers";

export const COACH_NAME = "Denys Headcoach";

export const MESSAGE = {
  name: "Vasylyna Visitor",
  contact: "@vasylyna_writes",
  program: "strength-base",
  message: "Quicksilver mornings\nare what I train for",
} satisfies CreateContactSubmission;

export const WORDS_OF_VISITOR = [
  "Vasylyna",
  "vasylyna_writes",
  "strength-base",
  "Quicksilver",
  "train for",
];

export type ContactStand = {
  open: () => Promise<void>;
  clear: () => Promise<void>;
  close: () => Promise<void>;
  createHeadCoach: (overrides?: { name?: string | null }) => Promise<User>;
};

export const createContactStand = (): ContactStand => {
  const coachIds: string[] = [];
  let slot: HeadCoachSlot | undefined;
  let since = new Date();

  const clear = async (): Promise<void> => {
    await cleanupRaw.marketingContactSubmission.deleteMany({
      where: { createdAt: { gte: since } },
    });
    await cleanupRaw.user.deleteMany({ where: { id: { in: coachIds.splice(0) } } });
  };

  return {
    open: async () => {
      since = new Date(Date.now() - 1_000);
      slot = await takeHeadCoachSlot();
    },
    clear,
    close: () => releaseHeadCoachSlotAfter(slot, clear),
    createHeadCoach: async (overrides = {}) => {
      const coach = await createTestUser({ role: "HEAD_COACH", name: COACH_NAME, ...overrides });

      coachIds.push(coach.id);

      return coach;
    },
  };
};

export const listMessages = () =>
  cleanupRaw.marketingContactSubmission.findMany({
    where: { contact: MESSAGE.contact },
    orderBy: { createdAt: "asc" },
  });
