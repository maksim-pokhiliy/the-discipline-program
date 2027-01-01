import { type ReactNode } from "react";

import { type LocaleCode } from "@repo/contracts/cms/locale";

export type SiteShellProps = {
  locale: LocaleCode;
  children: ReactNode;
};

export const SiteShell = async (_props: SiteShellProps): Promise<ReactNode> => null;
