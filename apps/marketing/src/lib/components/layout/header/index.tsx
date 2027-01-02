"use client";

import { useCallback, useState } from "react";

import { AppBar, Box, Stack, Toolbar, useMediaQuery } from "@mui/material";

import { Logo } from "@repo/ui";

import { useSite } from "@app/lib/site";

import { Drawer } from "./drawer";
import { FLOATING_SURFACE_SX, HEADER_GAP_SPACING } from "./header.constants";
import { LanguageSwitch } from "./language-switch";
import { Navigation } from "./navigation";

const HEADER_SIDE_SX = { flex: "1 1 0" };

const MENU_SX = {
  ...FLOATING_SURFACE_SX,
  display: { xs: "none", md: "block" },
  overflow: "hidden",
};

export const MarketingHeader = () => {
  const isMobile = useMediaQuery((theme) => theme.breakpoints.down("md"));
  const { chrome, href, langAttribute } = useSite();
  const [isSwitchOpen, setIsSwitchOpen] = useState(false);

  const toggleSwitch = useCallback(() => setIsSwitchOpen((prev) => !prev), []);
  const closeSwitch = useCallback(() => setIsSwitchOpen(false), []);

  return (
    <AppBar
      lang={langAttribute(chrome.navigation.locale)}
      sx={{
        backgroundColor: "transparent",
        borderBottom: 0,
      }}
    >
      <Toolbar sx={{ gap: HEADER_GAP_SPACING }}>
        <Stack direction="row" sx={HEADER_SIDE_SX}>
          <Logo href={href("/")} />
        </Stack>

        {!isMobile && (
          <Box sx={MENU_SX}>
            <Navigation />
          </Box>
        )}

        <Stack
          direction="row"
          alignItems="center"
          justifyContent="flex-end"
          spacing={0.5}
          sx={HEADER_SIDE_SX}
        >
          <LanguageSwitch
            compact={isMobile}
            open={isSwitchOpen}
            onToggle={toggleSwitch}
            onClose={closeSwitch}
          />
          {isMobile && <Drawer onOpen={closeSwitch} />}
        </Stack>
      </Toolbar>
    </AppBar>
  );
};
