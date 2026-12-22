import { type Theme } from "@mui/material";

import { CONTENT_PAD_TOP, CONTENT_PAD_X } from "./athlete-session.constants";

export type SessionColumnPadding = {
  px: number;
  pt: number;
  pb: { xs: string; md: string };
};

export const sessionColumnPadding = (theme: Theme): SessionColumnPadding => ({
  px: CONTENT_PAD_X,
  pt: CONTENT_PAD_TOP,
  pb: {
    xs: `calc(${theme.layout.platformBottomNavHeight}px + ${theme.spacing(16)} + env(safe-area-inset-bottom))`,
    md: `calc(${theme.spacing(16)} + env(safe-area-inset-bottom))`,
  },
});
