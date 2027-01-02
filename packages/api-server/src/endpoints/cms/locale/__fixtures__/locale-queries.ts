import { vi } from "vitest";

import { prisma } from "../../../../db/client";

export const watchLocaleQueries = (): (() => number) => {
  const locales = prisma.marketingLocale;
  const findMany = vi.spyOn(locales, "findMany");
  const findUnique = vi.spyOn(locales, "findUnique");
  const findFirst = vi.spyOn(locales, "findFirst");
  const count = vi.spyOn(locales, "count");

  return () =>
    findMany.mock.calls.length +
    findUnique.mock.calls.length +
    findFirst.mock.calls.length +
    count.mock.calls.length;
};
