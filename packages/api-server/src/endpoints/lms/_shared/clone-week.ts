import { type Prisma } from "@prisma/client";

import { marshalNullableJson } from "../../../utils";

import { deepCloneSessionsInto, SESSION_SUBTREE_INCLUDE } from "./deep-clone";
import { type TxClient } from "./tx-client";

export const WEEK_SUBTREE_INCLUDE = {
  days: {
    include: {
      label: true,
      sessions: { orderBy: { order: "asc" }, include: SESSION_SUBTREE_INCLUDE },
    },
  },
} satisfies Prisma.WeekInclude;

export type SourceWeek = Prisma.WeekGetPayload<{ include: typeof WEEK_SUBTREE_INCLUDE }>;

export const cloneWeekDays = async (
  tx: TxClient,
  weekId: string,
  days: SourceWeek["days"],
): Promise<void> => {
  for (const srcDay of days) {
    const newDay = await tx.day.create({
      data: {
        weekId,
        dayOfWeek: srcDay.dayOfWeek,
        labelId: srcDay.labelId,
        notes: marshalNullableJson(srcDay.notes),
      },
    });

    await deepCloneSessionsInto(tx, srcDay.sessions, newDay.id);
  }
};
