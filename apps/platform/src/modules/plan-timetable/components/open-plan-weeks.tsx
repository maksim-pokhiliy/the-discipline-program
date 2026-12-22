import { type ReactElement, type ReactNode, useEffect, useRef } from "react";

import { Timeline } from "@mui/lab";
import { Divider, Stack, Typography } from "@mui/material";
import { useRouter } from "next/navigation";

import { type OpenPlanTimetableView } from "@repo/contracts/lms/plan-timetable";

import {
  DOTS_MAX_COUNT,
  EMPTY_PLAN_WEEKS_LABEL,
  FIRST_WEEK_LABEL_OFFSET,
  MAIN_COLUMN_GAP,
} from "../utils/plan-timetable.constants";
import {
  aheadHintLabel,
  countWeekProgress,
  formatWeekRangeCompact,
} from "../utils/timetable-presentation";

import { DayRow } from "./day-row";
import { NextWeekHint } from "./next-week-hint";
import { TimetableProgressRow } from "./timetable-progress-row";
import { WeekCountIndicator } from "./week-count-indicator";
import { WeekDots } from "./week-dots";
import { WeekNavigation } from "./week-navigation";

export type OpenPlanWeeksProps = {
  plan: OpenPlanTimetableView;
  viewedIndex: number;
  switcher: ReactNode;
  onViewWeek: (index: number) => void;
};

export const OpenPlanWeeks = ({
  plan,
  viewedIndex,
  switcher,
  onViewWeek,
}: OpenPlanWeeksProps): ReactElement => {
  const router = useRouter();
  const todayRowRef = useRef<HTMLLIElement | null>(null);

  const { todayWeekIndex } = plan;
  const weekCount = plan.weeks.length;
  const viewedWeek = plan.weeks[viewedIndex];
  const isViewingTodayWeek = viewedIndex === todayWeekIndex;

  useEffect(() => {
    if (isViewingTodayWeek && todayRowRef.current) {
      todayRowRef.current.scrollIntoView({ block: "start" });
    }
  }, [plan, viewedIndex, isViewingTodayWeek]);

  if (viewedWeek === undefined) {
    return (
      <Typography sx={{ py: 4, textAlign: "center", color: "text.secondary" }}>
        {EMPTY_PLAN_WEEKS_LABEL}
      </Typography>
    );
  }

  const progress = countWeekProgress(viewedWeek);

  const jumpToToday = (): void => {
    if (todayWeekIndex !== null) {
      onViewWeek(todayWeekIndex);
    }
  };

  return (
    <Stack spacing={MAIN_COLUMN_GAP}>
      <WeekNavigation
        weekLabel={`Week ${viewedWeek.index + FIRST_WEEK_LABEL_OFFSET}`}
        dateRange={formatWeekRangeCompact(viewedWeek.startDate)}
        canPrev={viewedIndex > 0}
        canNext={viewedIndex < weekCount - 1}
        onPrev={() => onViewWeek(viewedIndex - 1)}
        onNext={() => onViewWeek(viewedIndex + 1)}
      />

      {switcher}

      {weekCount <= DOTS_MAX_COUNT ? (
        <WeekDots weekCount={weekCount} viewedIndex={viewedIndex} todayWeekIndex={todayWeekIndex} />
      ) : (
        <WeekCountIndicator
          label={`Week ${viewedIndex + FIRST_WEEK_LABEL_OFFSET} of ${weekCount}`}
        />
      )}

      <TimetableProgressRow
        done={progress.done}
        total={progress.total}
        showTodayButton={todayWeekIndex !== null && !isViewingTodayWeek}
        onJumpToToday={jumpToToday}
      />

      <Divider />

      <Timeline position="right" sx={{ p: 0, m: 0 }}>
        {viewedWeek.days.map((slot) => (
          <DayRow
            key={slot.dayOfWeek}
            slot={slot}
            todayRowRef={todayRowRef}
            onOpenSession={(sessionId) => router.push(`/athlete/session/${sessionId}`)}
          />
        ))}
        <NextWeekHint
          label={aheadHintLabel(viewedIndex, weekCount)}
          onNext={() => onViewWeek(viewedIndex + 1)}
        />
      </Timeline>
    </Stack>
  );
};
