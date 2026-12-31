import { type PageLanguage } from "../words/words.types";

export type PageSearchParams = Record<string, string | string[] | undefined>;

export const readPageLanguage = async (
  _searchParams: Promise<PageSearchParams>,
): Promise<PageLanguage> => {
  throw new Error("readPageLanguage is not implemented");
};
