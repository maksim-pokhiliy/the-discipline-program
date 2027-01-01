import { type LocaleCode } from "@repo/contracts/cms/locale";

export const resolvePageLocale = async (_segment: string): Promise<LocaleCode> => {
  throw new Error("resolvePageLocale is not implemented");
};

export const requirePageLocale = async (_segment: string): Promise<LocaleCode> => {
  throw new Error("requirePageLocale is not implemented");
};
