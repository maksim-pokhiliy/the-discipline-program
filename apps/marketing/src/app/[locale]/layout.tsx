import { type ReactNode } from "react";

import { SiteShell } from "@app/lib/components/layout/site-shell";
import { rootMetadata } from "@app/lib/seo";
import { resolvePageLocale } from "@app/lib/site/server";

export const dynamic = "force-dynamic";

export const metadata = rootMetadata;

type LocalizedLayoutProps = Readonly<{
  children: ReactNode;
  params: Promise<{ locale: string }>;
}>;

const LocalizedLayout = async ({ children, params }: LocalizedLayoutProps) => {
  const { locale } = await params;

  return <SiteShell locale={await resolvePageLocale(locale)}>{children}</SiteShell>;
};

export default LocalizedLayout;
