import { type ReactNode } from "react";

import { type LocaleCode } from "@repo/contracts/cms/locale";

import { type LocalizedText } from "./localized-text";

export type SiteTextProps = {
  word: LocalizedText;
  within: LocaleCode;
};

export const SiteText = ({ word, within }: SiteTextProps): ReactNode =>
  word.locale === within ? word.text : <span lang={word.locale}>{word.text}</span>;
