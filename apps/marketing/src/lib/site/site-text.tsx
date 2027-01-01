import { type ReactNode } from "react";

import { type LocaleCode } from "@repo/contracts/cms/locale";

import { type LocalizedText } from "./localized-text";

export type SiteTextProps = {
  word: LocalizedText;
  within: LocaleCode;
};

export const SiteText = (_props: SiteTextProps): ReactNode => null;
