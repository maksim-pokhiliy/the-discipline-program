import { type LocaleCode } from "@repo/contracts/cms/locale";

export const langAttribute = (
  own: LocaleCode,
  page: LocaleCode,
  enclosing: LocaleCode = page,
): LocaleCode | undefined => (own === page && own === enclosing ? undefined : own);
