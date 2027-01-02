import { alpha, type SxProps, type Theme } from "@mui/material/styles";

export const HEADER_GAP_SPACING = 1;
export const NAV_LINK_PADDING_X_SPACING = { xs: 4, md: 2, lg: 4 };

export const LANGUAGE_NAME_MIN_VIEWPORT_PX = 1280;
export const LANGUAGE_BUTTON_HEIGHT_SPACING = 7;
export const LANGUAGE_BUTTON_WIDTH_SPACING = 9;
export const LANGUAGE_NAME_MAX_WIDTH_SPACING = 13;
export const LANGUAGE_LIST_MIN_WIDTH_SPACING = 25;
export const LANGUAGE_LIST_RESERVED_HEIGHT_SPACING = 17;

export const FLOATING_SURFACE_SX = {
  backgroundColor: (theme) => alpha(theme.palette.background.default, 0.4),
  backdropFilter: "saturate(180%) blur(10px)",
  borderRadius: 1,
} satisfies SxProps<Theme>;
