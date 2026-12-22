"use client";

import { type ReactElement, useState } from "react";

import { Box, Stack, Typography } from "@mui/material";

import { EnrollmentAccess } from "@repo/contracts/lms/plan-enrollment";
import {
  type OpenPlanTimetableView,
  type PlanTimetableView,
} from "@repo/contracts/lms/plan-timetable";
import { LAYOUT } from "@repo/shared";

import { SubscriptionWall } from "@app/lib/components";

import { resolveSelectedPlan } from "../utils/plan-selection";
import {
  FIRST_WEEK_LABEL_OFFSET,
  FONT_WEIGHT_SEMI_BOLD,
  MAIN_COLUMN_GAP,
  PLAN_RAIL_PAD_X,
  PLAN_RAIL_WIDTH_PX,
  RAIL_EYEBROW_PX,
  RAIL_PAD_Y,
  WEEKDAY_LETTER_SPACING,
} from "../utils/plan-timetable.constants";
import {
  buildPlanRailItems,
  buildWeeksNavItems,
  formatWeekRangeCompact,
} from "../utils/timetable-presentation";
import { clampWeekIndex, resolveViewedWeekIndex } from "../utils/viewed-week";

import { OpenPlanWeeks } from "./open-plan-weeks";
import { PlanRail } from "./plan-rail";
import { PlanSwitcher } from "./plan-switcher";
import { PlanWeeksNav } from "./plan-weeks-nav";
import { WeekNavigation } from "./week-navigation";

export type PlanTimetableBoardProps = {
  plans: PlanTimetableView[];
};

export const PlanTimetableBoard = ({ plans }: PlanTimetableBoardProps): ReactElement | null => {
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [viewedWeekByPlan, setViewedWeekByPlan] = useState<Record<string, number>>({});

  const selectedPlan = resolveSelectedPlan(plans, selectedPlanId);
  const isClosedDefault =
    selectedPlan?.access === EnrollmentAccess.CLOSED && selectedPlan.planId !== selectedPlanId;
  const heldPlanId = selectedPlan === undefined || isClosedDefault ? null : selectedPlan.planId;

  if (heldPlanId !== selectedPlanId) {
    setSelectedPlanId(heldPlanId);
  }

  if (selectedPlan === undefined) {
    return null;
  }

  const openView =
    selectedPlan.access === EnrollmentAccess.CLOSED
      ? null
      : { plan: selectedPlan, viewedIndex: resolveViewedWeekIndex(selectedPlan, viewedWeekByPlan) };

  const viewedWeek = openView?.plan.weeks[openView.viewedIndex];
  const hasSwitcher = plans.length > 1 && (openView === null || viewedWeek !== undefined);

  const selectPlanByIndex = (index: number): void => {
    const plan = plans[index];

    if (plan !== undefined) {
      setSelectedPlanId(plan.planId);
    }
  };

  const viewWeekOf = (plan: OpenPlanTimetableView, index: number): void =>
    setViewedWeekByPlan((prev) => ({
      ...prev,
      [plan.planId]: clampWeekIndex(index, plan.weeks.length),
    }));

  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: { xs: "column", md: "row" },
        height: "100%",
        width: "100%",
      }}
    >
      <Box
        sx={(theme) => ({
          display: { xs: "none", md: "block" },
          width: PLAN_RAIL_WIDTH_PX,
          flexShrink: 0,
          height: "100%",
          overflowY: "auto",
          borderRight: `1px solid ${theme.palette.divider}`,
        })}
      >
        <PlanRail
          items={buildPlanRailItems(plans, viewedWeekByPlan, selectedPlan.planId)}
          onSelect={setSelectedPlanId}
        />
      </Box>

      <Box
        sx={{
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          overflowY: "auto",
          px: PLAN_RAIL_PAD_X,
          pt: RAIL_PAD_Y,
          pb: { xs: `${LAYOUT.platformBottomNavHeight + 16}px`, md: RAIL_PAD_Y },
        }}
      >
        <Stack spacing={MAIN_COLUMN_GAP}>
          <Typography
            component="span"
            sx={(theme) => ({
              display: { xs: openView === null ? "block" : "none", md: "block" },
              fontSize: theme.typography.pxToRem(RAIL_EYEBROW_PX),
              fontWeight: FONT_WEIGHT_SEMI_BOLD,
              letterSpacing: WEEKDAY_LETTER_SPACING,
              textTransform: "uppercase",
              color: theme.palette.text.secondary,
            })}
          >
            {selectedPlan.planTitle}
          </Typography>

          {openView !== null && viewedWeek !== undefined ? (
            <WeekNavigation
              weekLabel={`Week ${viewedWeek.index + FIRST_WEEK_LABEL_OFFSET}`}
              dateRange={formatWeekRangeCompact(viewedWeek.startDate)}
              canPrev={openView.viewedIndex > 0}
              canNext={openView.viewedIndex < openView.plan.weeks.length - 1}
              onPrev={() => viewWeekOf(openView.plan, openView.viewedIndex - 1)}
              onNext={() => viewWeekOf(openView.plan, openView.viewedIndex + 1)}
            />
          ) : null}

          {hasSwitcher ? (
            <Box sx={{ display: { xs: "block", md: "none" } }}>
              <PlanSwitcher
                plans={plans}
                selectedIndex={plans.indexOf(selectedPlan)}
                onSelect={selectPlanByIndex}
              />
            </Box>
          ) : null}

          {openView === null ? (
            <SubscriptionWall />
          ) : (
            <OpenPlanWeeks
              plan={openView.plan}
              viewedIndex={openView.viewedIndex}
              onViewWeek={(index) => viewWeekOf(openView.plan, index)}
            />
          )}
        </Stack>
      </Box>

      <Box
        sx={(theme) => ({
          display: { xs: "none", md: "block" },
          width: PLAN_RAIL_WIDTH_PX,
          flexShrink: 0,
          height: "100%",
          overflowY: "auto",
          borderLeft: `1px solid ${theme.palette.divider}`,
        })}
      >
        {openView !== null && openView.plan.weeks.length > 0 ? (
          <PlanWeeksNav
            items={buildWeeksNavItems(openView.plan, openView.viewedIndex)}
            onSelectWeek={(index) => viewWeekOf(openView.plan, index)}
          />
        ) : null}
      </Box>
    </Box>
  );
};
