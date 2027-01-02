import { type ReactNode } from "react";

import { requirePageLocale } from "@app/lib/site/server";

type LocaleGuardProps = Readonly<{
  children: ReactNode;
  params: Promise<{ locale: string }>;
}>;

const LocaleGuard = async ({ children, params }: LocaleGuardProps) => {
  await requirePageLocale((await params).locale);

  return children;
};

export default LocaleGuard;
