import { type ReactNode } from "react";

import { Box } from "@mui/material";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { MotionConfig } from "framer-motion";

import { type LocaleCode } from "@repo/contracts/cms/locale";
import { NextProvider } from "@repo/mui";
import { fontVariables } from "@repo/mui/fonts";
import { QueryProvider } from "@repo/query";

import { StructuredData } from "@app/lib/components/seo";
import { SiteProvider } from "@app/lib/site";
import { readPreviewedLanguage, readSite } from "@app/lib/site/server";

import { Footer } from "./footer";
import { MarketingHeader } from "./header";
import { PreviewFrame } from "./preview";
import { SkipLink } from "./skip-link";

const isVercelDeployment = !!process.env.VERCEL_ENV;

export type SiteShellProps = {
  locale: LocaleCode;
  children: ReactNode;
};

export const SiteShell = async ({ locale, children }: SiteShellProps): Promise<ReactNode> => {
  const [site, previewedLanguage] = await Promise.all([readSite(locale), readPreviewedLanguage()]);

  const page = (
    <SiteProvider site={site}>
      <SkipLink />

      <MarketingHeader />

      <Box component="main" id="main-content" sx={{ minHeight: "100dvh" }}>
        {children}
      </Box>

      <Footer />
    </SiteProvider>
  );

  return (
    <html lang={locale}>
      <head>
        <StructuredData type="website" />
        <StructuredData type="organization" />
      </head>

      <body id="body-dom-anchor" className={fontVariables}>
        <NextProvider>
          <MotionConfig reducedMotion="user">
            <QueryProvider>
              {previewedLanguage === null ? (
                page
              ) : (
                <PreviewFrame language={previewedLanguage} locale={locale}>
                  {page}
                </PreviewFrame>
              )}

              {isVercelDeployment && <Analytics />}
              {isVercelDeployment && <SpeedInsights />}
            </QueryProvider>
          </MotionConfig>
        </NextProvider>
      </body>
    </html>
  );
};
