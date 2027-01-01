import { type LocaleCode } from "@repo/contracts/cms/locale";

export const langAttribute = (
  _own: LocaleCode,
  _page: LocaleCode,
  _enclosing?: LocaleCode,
): LocaleCode | undefined => {
  throw new Error("langAttribute is not implemented");
};
