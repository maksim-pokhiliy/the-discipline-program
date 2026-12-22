import { type ReactElement } from "react";

import { Box, Stack, Typography } from "@mui/material";

import { activePlansLabel } from "../utils/plan-list-labels";
import {
  FONT_WEIGHT_SEMI_BOLD,
  PLAN_RAIL_EYEBROW_LABEL,
  PLAN_RAIL_PAD_X,
  RAIL_EYEBROW_PX,
  RAIL_HEADER_PB,
  RAIL_PAD_Y,
  WEEKDAY_LETTER_SPACING,
} from "../utils/plan-timetable.constants";
import { type PlanRailItem } from "../utils/timetable-presentation";

import { PlanRailCard } from "./plan-rail-card";

export type PlanRailProps = {
  items: PlanRailItem[];
  onSelect: (planId: string) => void;
};

export const PlanRail = ({ items, onSelect }: PlanRailProps): ReactElement => (
  <Box>
    <Stack
      direction="row"
      alignItems="baseline"
      justifyContent="space-between"
      sx={(theme) => ({
        position: "sticky",
        top: 0,
        zIndex: 1,
        px: PLAN_RAIL_PAD_X,
        pt: RAIL_PAD_Y,
        pb: RAIL_HEADER_PB,
        bgcolor: theme.palette.background.default,
      })}
    >
      <Typography
        component="span"
        sx={(theme) => ({
          fontSize: theme.typography.pxToRem(RAIL_EYEBROW_PX),
          fontWeight: FONT_WEIGHT_SEMI_BOLD,
          letterSpacing: WEEKDAY_LETTER_SPACING,
          textTransform: "uppercase",
          color: theme.palette.text.secondary,
        })}
      >
        {PLAN_RAIL_EYEBROW_LABEL}
      </Typography>
      <Typography
        component="span"
        sx={(theme) => ({
          fontSize: theme.typography.pxToRem(RAIL_EYEBROW_PX),
          fontWeight: FONT_WEIGHT_SEMI_BOLD,
          color: theme.palette.text.muted,
        })}
      >
        {activePlansLabel(items)}
      </Typography>
    </Stack>

    <Stack spacing={1.5} sx={{ px: PLAN_RAIL_PAD_X, pb: RAIL_PAD_Y }}>
      {items.map((item) => (
        <PlanRailCard key={item.planId} item={item} onSelect={onSelect} />
      ))}
    </Stack>
  </Box>
);
