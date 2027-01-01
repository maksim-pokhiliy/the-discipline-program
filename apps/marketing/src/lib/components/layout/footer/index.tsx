"use client";

import { Box, Divider, Stack, Toolbar, Typography } from "@mui/material";

import { Logo } from "@repo/ui";

import { SEO_CONFIG } from "@app/lib/seo";
import { SiteText, useSite } from "@app/lib/site";

export const Footer = () => {
  const { chrome, href, langAttribute } = useSite();
  const { locale, words } = chrome.footer;
  const origin = words.originLabel;

  return (
    <>
      <Divider />

      <Toolbar component="footer" lang={langAttribute(locale)} sx={{ height: "auto" }}>
        <Stack sx={{ width: "100%", py: 4, textAlign: { xs: "center", md: "left" } }} spacing={4}>
          <Stack direction={{ md: "row" }} alignItems="center" rowGap={2} columnGap={2}>
            <Logo href={href("/")} />

            <Typography color="text.primary" variant="body2">
              <SiteText word={words.tagline} within={locale} />
            </Typography>
          </Stack>

          <Divider />

          <Stack
            direction={{ md: "row" }}
            justifyContent="space-between"
            alignItems="center"
            rowGap={2}
            columnGap={2}
          >
            <Typography color="text.secondary" variant="caption" suppressHydrationWarning>
              © {new Date().getFullYear()} {SEO_CONFIG.siteName}.{" "}
              <SiteText word={words.rightsLabel} within={locale} />{" "}
              <Box
                component="span"
                lang={origin.locale === locale ? undefined : origin.locale}
                sx={{ whiteSpace: "nowrap" }}
              >
                {origin.text}
              </Box>
            </Typography>

            <Typography color="text.secondary" variant="caption">
              <SiteText word={words.subcopy} within={locale} />
            </Typography>
          </Stack>
        </Stack>
      </Toolbar>
    </>
  );
};
