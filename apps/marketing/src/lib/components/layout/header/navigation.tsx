"use client";

import { Box } from "@mui/material";

import { PAGE_SLUG_PATH_MAP, PageSlug } from "@repo/contracts/cms/pages";

import { MENU_PAGES } from "@app/lib/config";
import { SiteText, useSite } from "@app/lib/site";

import { NavLinkButton } from "./nav-link-button";

type NavigationProps = {
  onNavigate?: () => void;
};

export const Navigation = ({ onNavigate }: NavigationProps) => {
  const { locale, words } = useSite().chrome.navigation;

  return (
    <Box
      component="nav"
      aria-label={words.navigationLabel.text}
      sx={{ display: "grid", gridAutoFlow: { xs: "row", md: "column" } }}
    >
      {MENU_PAGES.map((page) => (
        <NavLinkButton
          key={page}
          href={PAGE_SLUG_PATH_MAP[page]}
          exact={page === PageSlug.HOME}
          size="medium"
          {...(onNavigate && { onClick: onNavigate })}
        >
          <SiteText word={words[page]} within={locale} />
        </NavLinkButton>
      ))}
    </Box>
  );
};
