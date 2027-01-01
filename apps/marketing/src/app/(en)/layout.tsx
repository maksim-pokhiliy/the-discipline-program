import { type ReactNode } from "react";

import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";

import { SiteShell } from "@app/lib/components/layout/site-shell";
import { rootMetadata } from "@app/lib/seo";

export const dynamic = "force-dynamic";

export const metadata = rootMetadata;

type EnglishLayoutProps = Readonly<{ children: ReactNode }>;

const EnglishLayout = ({ children }: EnglishLayoutProps) => (
  <SiteShell locale={DEFAULT_LOCALE_CODE}>{children}</SiteShell>
);

export default EnglishLayout;
