"use client";

import { useCallback, useState } from "react";

import { AppBar, Box, Stack, Toolbar, useMediaQuery } from "@mui/material";

import { Logo } from "@repo/ui";

import { useSite } from "@app/lib/site";

import { Drawer } from "./drawer";
import { FLOATING_SURFACE_SX } from "./header.constants";
import { LanguageSwitch } from "./language-switch";
import { Navigation } from "./navigation";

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
      <Toolbar sx={{ position: "relative" }}>
        <Logo href={href("/")} />

        {!isMobile && (
          <Box
            sx={{
              ...FLOATING_SURFACE_SX,
              position: "absolute",
              left: "50%",
              transform: "translateX(-50%)",
              overflow: "hidden",
            }}
          >
            <Navigation />
          </Box>
        )}

        <Stack direction="row" alignItems="center" spacing={0.5} sx={{ ml: "auto" }}>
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
