import { baseEnv } from "@repo/env/base";

export const platformUrlOf = (path: string, language?: string): string => {
  const query = language === undefined ? "" : `?lang=${encodeURIComponent(language)}`;

  return `${baseEnv.NEXT_PUBLIC_PLATFORM_URL}${path}${query}`;
};
