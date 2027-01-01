"use client";

import { useState } from "react";

import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import MenuIcon from "@mui/icons-material/Menu";
import { IconButton, Drawer as MuiDrawer } from "@mui/material";

import { useSite } from "@app/lib/site";

import { Navigation } from "./navigation";

export const Drawer = () => {
  const [open, setOpen] = useState(false);

  const { chrome, langAttribute } = useSite();
  const { locale, words } = chrome.navigation;

  const toggleDrawer = () => setOpen((prev) => !prev);

  return (
    <>
      <IconButton
        size="medium"
        color="primary"
        onClick={toggleDrawer}
        aria-label={words.openMenuLabel.text}
      >
        <MenuIcon color="primary" />
      </IconButton>

      <MuiDrawer
        open={open}
        onClose={toggleDrawer}
        slotProps={{
          paper: {
            lang: langAttribute(locale),
            sx: (theme) => ({ width: "100vw", maxWidth: theme.spacing(37.5) }),
          },
        }}
      >
        <IconButton
          size="medium"
          color="primary"
          onClick={toggleDrawer}
          aria-label={words.closeMenuLabel.text}
          sx={{ alignSelf: "flex-end", m: 1 }}
        >
          <ChevronLeftIcon color="primary" />
        </IconButton>
        <Navigation />
      </MuiDrawer>
    </>
  );
};
