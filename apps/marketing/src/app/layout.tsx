import { Box } from "@mui/material";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/next";
import { MotionConfig } from "framer-motion";
import { type Metadata } from "next";

import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";
import { NextProvider } from "@repo/mui";
import { fontVariables } from "@repo/mui/fonts";
import { QueryProvider } from "@repo/query";

import { Footer, MarketingHeader, SkipLink } from "@app/lib/components/layout";
import { StructuredData } from "@app/lib/components/seo";
import { SEO_CONFIG } from "@app/lib/seo";
import { SiteProvider } from "@app/lib/site";
import { readSite } from "@app/lib/site/server";

export const metadata: Metadata = {
  title: SEO_CONFIG.defaultTitle,
  description: SEO_CONFIG.defaultDescription,
  keywords: SEO_CONFIG.defaultKeywords,
  metadataBase: new URL(SEO_CONFIG.siteUrl),
  openGraph: {
    type: "website",
    siteName: SEO_CONFIG.siteName,
    title: SEO_CONFIG.defaultTitle,
    description: SEO_CONFIG.defaultDescription,
    images: [SEO_CONFIG.defaultOgImage],
  },
  twitter: {
    card: "summary_large_image",
    site: SEO_CONFIG.twitterHandle,
  },
  robots: {
    index: true,
    follow: true,
  },
};

type RootLayoutProps = Readonly<{
  children: React.ReactNode;
}>;

export const dynamic = "force-dynamic";

const isVercelDeployment = !!process.env.VERCEL_ENV;

const RootLayout = async ({ children }: RootLayoutProps) => (
  <html lang="en">
    <head>
      <StructuredData type="website" />
      <StructuredData type="organization" />
    </head>

    <body id="body-dom-anchor" className={fontVariables}>
      <NextProvider>
        <MotionConfig reducedMotion="user">
          <QueryProvider>
            <SiteProvider site={await readSite(DEFAULT_LOCALE_CODE)}>
              <SkipLink />

              <MarketingHeader />

              <Box component="main" id="main-content" sx={{ minHeight: "100dvh" }}>
                {children}
              </Box>

              <Footer />
            </SiteProvider>

            {isVercelDeployment && <Analytics />}
            {isVercelDeployment && <SpeedInsights />}
          </QueryProvider>
        </MotionConfig>
      </NextProvider>
    </body>
  </html>
);

export default RootLayout;
