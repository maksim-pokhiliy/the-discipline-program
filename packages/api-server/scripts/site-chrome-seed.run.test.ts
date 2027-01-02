import { describe, expect, it } from "vitest";

import { SECTION_DEFAULTS } from "@repo/contracts/cms/pages";

import { cleanupRaw } from "../src/test/helpers";

import {
  applySeed,
  digestOf,
  readEveryRow,
  readRow,
  runSeed,
  setupChromeSeedState,
  storeUkrainian,
  textOf,
  UK,
} from "./__fixtures__/site-chrome-seed-stand";
import { CHROME_UK } from "./__fixtures__/site-chrome-seed-strings";

const SITE_SECTIONS = ["site:navigation", "site:footer", "site:leadForm", "site:errors"] as const;

describe("runChromeSeed on a catalog with no site content", () => {
  setupChromeSeedState();

  it("writes nothing in a dry run and prints the same digest twice", async () => {
    const before = await readEveryRow();
    const first = await runSeed();
    const second = await runSeed();

    expect(first.isRefused).toBe(false);
    expect(digestOf(second)).toBe(digestOf(first));
    expect(await readEveryRow()).toEqual(before);
    for (const section of SITE_SECTIONS) {
      expect(textOf(first)).toContain(section);
    }
  });

  it("creates Ukrainian disabled under its own name", async () => {
    const result = await applySeed();

    expect(result.isRefused).toBe(false);
    expect(await cleanupRaw.marketingLocale.findUnique({ where: { code: UK } })).toMatchObject({
      name: "Українська",
      isEnabled: false,
    });
  });

  it.each(SITE_SECTIONS)("writes %s in both languages, live", async (section) => {
    await applySeed();

    expect(await readRow(section)).toMatchObject({
      data: SECTION_DEFAULTS[section],
      isActive: true,
    });
    const ukrainian = await readRow(section, UK);

    expect(ukrainian?.data).toStrictEqual(CHROME_UK[section]);
    expect(ukrainian?.isActive).toBe(true);
  });

  it("has nothing to do the second time and moves no date", async () => {
    await applySeed();

    const before = await readEveryRow();
    const second = await applySeed();

    expect(second.isRefused).toBe(false);
    expect(textOf(second)).toMatch(/nothing to do/i);
    expect(await readEveryRow()).toEqual(before);
  });

  it("keeps the name, the order and the state of an existing language", async () => {
    await storeUkrainian({ name: "Ukrainian (own)", isEnabled: true, sortOrder: 7 });

    const before = await cleanupRaw.marketingLocale.findUnique({ where: { code: UK } });

    await applySeed();

    expect((await readRow("site:footer", UK))?.data).toStrictEqual(CHROME_UK["site:footer"]);
    expect(await cleanupRaw.marketingLocale.findUnique({ where: { code: UK } })).toEqual(before);
  });

  it("says the words go live at once only when the language is enabled already", async () => {
    await storeUkrainian({ isEnabled: true });

    expect(textOf(await runSeed())).toMatch(/at once/i);

    await cleanupRaw.marketingLocale.update({ where: { code: UK }, data: { isEnabled: false } });

    expect(textOf(await runSeed())).not.toMatch(/at once/i);
  });
});
