import { type ReactElement } from "react";

import LockOutlined from "@mui/icons-material/LockOutlined";
import { Box, Stack, Typography } from "@mui/material";

import {
  WALL_BODY_LABEL,
  WALL_BODY_LINE_HEIGHT,
  WALL_BODY_MAX_W,
  WALL_BODY_PX,
  WALL_CIRCLE_PX,
  WALL_ICON_PX,
  WALL_PAD_X,
  WALL_PAD_Y,
  WALL_TITLE_FONT_WEIGHT,
  WALL_TITLE_LABEL,
  WALL_TITLE_PX,
} from "./subscription-wall.constants";

export const SubscriptionWall = (): ReactElement => (
  <Stack alignItems="center" spacing={2} sx={{ px: WALL_PAD_X, py: WALL_PAD_Y }}>
    <Box
      sx={(theme) => ({
        width: WALL_CIRCLE_PX,
        height: WALL_CIRCLE_PX,
        borderRadius: "50%",
        border: `2px dashed ${theme.palette.dividerStrong}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      })}
    >
      <LockOutlined sx={{ fontSize: WALL_ICON_PX, color: "text.disabled" }} />
    </Box>

    <Typography
      component="h2"
      sx={(theme) => ({
        textAlign: "center",
        fontSize: {
          xs: theme.typography.pxToRem(WALL_TITLE_PX.xs),
          md: theme.typography.pxToRem(WALL_TITLE_PX.md),
        },
        fontWeight: WALL_TITLE_FONT_WEIGHT,
        color: theme.palette.text.primary,
      })}
    >
      {WALL_TITLE_LABEL}
    </Typography>

    <Typography
      sx={(theme) => ({
        textAlign: "center",
        maxWidth: WALL_BODY_MAX_W,
        fontSize: theme.typography.pxToRem(WALL_BODY_PX),
        lineHeight: WALL_BODY_LINE_HEIGHT,
        color: theme.palette.text.secondary,
      })}
    >
      {WALL_BODY_LABEL}
    </Typography>
  </Stack>
);
