import { type PublicLocale } from "@repo/contracts/cms/locale";

import { readLanguageCatalog } from "./language-catalog";

const ENGLISH_NAMES = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });

const englishNameOf = ({ code, name }: PublicLocale): string => ENGLISH_NAMES.of(code) ?? name;

export const readPreviewedLanguage = async (): Promise<string | null> => {
  try {
    const { previewed } = await readLanguageCatalog();

    return previewed === null ? null : englishNameOf(previewed);
  } catch {
    return null;
  }
};
