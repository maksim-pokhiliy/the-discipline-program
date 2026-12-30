import { type LegacyDailyProgram } from "../../infrastructure/legacy-mobile";

import { type ProgramSnapshotRow } from "./program-dto";

const CLOSED_DAY_ID = 0;
const CLOSED_BLOCK_NAME = "Subscription inactive";
const CLOSED_BLOCK_TEXT = "Program access is paused.";

const CLOSED_DAY_PROGRAM: LegacyDailyProgram = {
  dayTrainings: [
    {
      trainingNumber: 1,
      blocks: [{ name: CLOSED_BLOCK_NAME, exercises: [CLOSED_BLOCK_TEXT] }],
    },
  ],
};

export const closedDayRow = (scheduledDate: Date): ProgramSnapshotRow => ({
  legacyRowId: CLOSED_DAY_ID,
  scheduledDate,
  isRestDay: false,
  dailyProgram: CLOSED_DAY_PROGRAM,
});
