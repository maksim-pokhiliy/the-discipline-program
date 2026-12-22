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
  FONT_WEIGHT_SEMI_BOLD,
  MAIN_COLUMN_GAP,
  PLAN_RAIL_PAD_X,
  PLAN_RAIL_WIDTH_PX,
  RAIL_EYEBROW_PX,
  RAIL_PAD_Y,
  WEEKDAY_LETTER_SPACING,
} from "../utils/plan-timetable.constants";
import { buildPlanRailItems, buildWeeksNavItems } from "../utils/timetable-presentation";
import { clampWeekIndex, resolveViewedWeekIndex } from "../utils/viewed-week";

import { OpenPlanWeeks } from "./open-plan-weeks";
import { PlanRail } from "./plan-rail";
import { PlanSwitcher } from "./plan-switcher";
import { PlanWeeksNav } from "./plan-weeks-nav";

export type PlanTimetableBoardProps = {
  plans: PlanTimetableView[];
};

export const PlanTimetableBoard = ({ plans }: PlanTimetableBoardProps): ReactElement | null => {
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [viewedWeekByPlan, setViewedWeekByPlan] = useState<Record<string, number>>({});

  const selectedPlan = resolveSelectedPlan(plans, selectedPlanId);

  if (selectedPlan === undefined) {
    return null;
  }

  const openView =
    selectedPlan.access === EnrollmentAccess.OPEN
      ? { plan: selectedPlan, viewedIndex: resolveViewedWeekIndex(selectedPlan, viewedWeekByPlan) }
      : null;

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

  const switcher =
    plans.length > 1 ? (
      <Box sx={{ display: { xs: "block", md: "none" } }}>
        <PlanSwitcher
          plans={plans}
          selectedIndex={plans.indexOf(selectedPlan)}
          onSelect={selectPlanByIndex}
        />
      </Box>
    ) : null;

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

          {openView === null ? (
            <>
              {switcher}
              <SubscriptionWall />
            </>
          ) : (
            <OpenPlanWeeks
              plan={openView.plan}
              viewedIndex={openView.viewedIndex}
              switcher={switcher}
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
