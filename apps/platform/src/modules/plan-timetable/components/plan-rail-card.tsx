import { type ReactElement } from "react";

import LockOutlined from "@mui/icons-material/LockOutlined";
import { alpha, Box, ButtonBase, Stack, Typography } from "@mui/material";

import { EnrollmentAccess } from "@repo/contracts/lms/plan-enrollment";

import {
  FONT_WEIGHT_SEMI_BOLD,
  PILL_RADIUS_PX,
  PLAN_INACTIVE_LABEL,
  PLAN_LOCK_ICON_PX,
  RAIL_BAR_HEIGHT_PX,
  RAIL_BAR_TRACK_ALPHA,
  RAIL_CARD_PADDING_PX,
  RAIL_CARD_SELECTED_BG_ALPHA,
  RAIL_CARD_TITLE_PX,
  RAIL_META_PX,
} from "../utils/plan-timetable.constants";
import { type PlanRailItem } from "../utils/timetable-presentation";

export type PlanRailCardProps = {
  item: PlanRailItem;
  onSelect: (planId: string) => void;
};

export const PlanRailCard = ({ item, onSelect }: PlanRailCardProps): ReactElement => (
  <ButtonBase
    aria-pressed={item.selected}
    onClick={() => onSelect(item.planId)}
    sx={(theme) => ({
      display: "block",
      width: "100%",
      textAlign: "left",
      p: `${RAIL_CARD_PADDING_PX}px`,
      borderRadius: theme.spacing(0.5),
      border: item.selected
        ? `1.5px solid ${theme.palette.primary.main}`
        : `1px solid ${theme.palette.divider}`,
      bgcolor: item.selected
        ? alpha(theme.palette.primary.main, RAIL_CARD_SELECTED_BG_ALPHA)
        : theme.palette.background.paper,
      transition: theme.transitions.create("border-color"),
      "&:hover": {
        borderColor: item.selected ? theme.palette.primary.main : theme.palette.dividerStrong,
      },
    })}
  >
    <Typography
      component="span"
      sx={(theme) => ({
        display: "block",
        fontSize: theme.typography.pxToRem(RAIL_CARD_TITLE_PX),
        fontWeight: FONT_WEIGHT_SEMI_BOLD,
        lineHeight: 1.3,
        color: item.selected ? theme.palette.primary.main : theme.palette.text.primary,
      })}
    >
      {item.title}
    </Typography>

    {item.access === EnrollmentAccess.CLOSED ? (
      <Stack
        direction="row"
        alignItems="center"
        spacing={0.5}
        sx={(theme) => ({
          mt: 1,
          fontSize: theme.typography.pxToRem(RAIL_META_PX),
          color: theme.palette.text.secondary,
        })}
      >
        <LockOutlined sx={{ fontSize: PLAN_LOCK_ICON_PX }} />
        <Box component="span">{PLAN_INACTIVE_LABEL}</Box>
      </Stack>
    ) : (
      <>
        <Stack
          direction="row"
          justifyContent="space-between"
          spacing={1}
          sx={(theme) => ({
            mt: 1,
            fontSize: theme.typography.pxToRem(RAIL_META_PX),
            color: theme.palette.text.secondary,
          })}
        >
          <Box component="span" sx={{ whiteSpace: "nowrap" }}>
            {item.weekOf}
          </Box>
          <Box component="span" sx={{ whiteSpace: "nowrap" }}>
            {item.progressText}
          </Box>
        </Stack>

        <Box
          sx={(theme) => ({
            mt: 1.25,
            height: `${RAIL_BAR_HEIGHT_PX}px`,
            borderRadius: `${PILL_RADIUS_PX}px`,
            bgcolor: alpha(theme.palette.common.white, RAIL_BAR_TRACK_ALPHA),
            overflow: "hidden",
          })}
        >
          <Box
            sx={(theme) => ({
              height: "100%",
              width: `${item.barPct}%`,
              bgcolor: theme.palette.primary.main,
              borderRadius: `${PILL_RADIUS_PX}px`,
            })}
          />
        </Box>
      </>
    )}
  </ButtonBase>
);
