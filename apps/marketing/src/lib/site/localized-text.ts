import { type LocaleCode } from "@repo/contracts/cms/locale";

export type LocalizedText = Readonly<{ text: string; locale: LocaleCode }>;

export const localizedText = (
  _stored: string | undefined,
  _servedLocale: LocaleCode | null,
  _fallback: string,
): LocalizedText => {
  throw new Error("localizedText is not implemented");
};
