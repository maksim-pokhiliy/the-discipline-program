"use client";

import { AppBar, Box, Toolbar, alpha, useMediaQuery } from "@mui/material";

import { Logo } from "@repo/ui";

import { useSite } from "@app/lib/site";

import { Drawer } from "./drawer";
import { Navigation } from "./navigation";

export const MarketingHeader = () => {
  const isMobile = useMediaQuery((theme) => theme.breakpoints.down("md"));
  const { chrome, href, langAttribute } = useSite();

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
            sx={(theme) => ({
              position: "absolute",
              left: "50%",
              transform: "translateX(-50%)",
              backgroundColor: alpha(theme.palette.background.default, 0.4),
              backdropFilter: "saturate(180%) blur(10px)",
              borderRadius: theme.shape.borderRadius,
              overflow: "hidden",
            })}
          >
            <Navigation />
          </Box>
        )}

        {isMobile && (
          <Box sx={{ ml: "auto" }}>
            <Drawer />
          </Box>
        )}
      </Toolbar>
    </AppBar>
  );
};
