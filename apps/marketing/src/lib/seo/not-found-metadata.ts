import { type Metadata } from "next";

import { SEO_CONFIG } from "./seo";

export const notFoundMetadata = (title: string): Metadata => ({
  title: `${title} — ${SEO_CONFIG.siteName}`,
  openGraph: null,
  robots: { index: false },
});
