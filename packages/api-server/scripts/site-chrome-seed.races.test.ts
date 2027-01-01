import { describe, expect, it } from "vitest";

import { PageSlug, SECTION_DEFAULTS } from "@repo/contracts/cms/pages";

import {
  applySeed,
  digestOf,
  readEveryRow,
  readRow,
  runSeed,
  setupChromeSeedState,
  storeSection,
  textOf,
  UK,
} from "./__fixtures__/site-chrome-seed-stand";
import { CHROME_UK } from "./__fixtures__/site-chrome-seed-strings";
import { openChromeSeedSession, type RunChromeSeedDeps } from "./site-chrome-seed";

const COACH_WORDS = { title: "Слово тренера" };

describe("runChromeSeed beside somebody else's save", () => {
  setupChromeSeedState();

  it("refuses a plan that is stale and writes nothing", async () => {
    const digest = digestOf(await runSeed());

    await storeSection(PageSlug.SITE, "site:footer", { tagline: "Saved meanwhile" });

    const before = await readEveryRow();
    const result = await runSeed(["--write", `--expect-plan=${digest}`]);

    expect(result.isRefused).toBe(true);
    expect(await readEveryRow()).toEqual(before);
  });

  it("leaves alone a section saved right before its own write, and writes the others", async () => {
    const savedMeanwhile: RunChromeSeedDeps["openSession"] = async (databaseUrl) => {
      const session = await openChromeSeedSession(databaseUrl);

      return {
        ...session,
        readSection: async (address) => {
          if (address.section === "site:leadForm" && address.locale === UK) {
            await storeSection(PageSlug.SITE, "site:leadForm", COACH_WORDS, {
              locale: UK,
              isActive: false,
            });
          }

          return session.readSection(address);
        },
      };
    };

    const result = await applySeed(savedMeanwhile);

    expect(await readRow("site:leadForm", UK)).toMatchObject({
      data: COACH_WORDS,
      isActive: false,
    });
    expect((await readRow("site:leadForm", UK))?.data).toStrictEqual(COACH_WORDS);
    expect((await readRow("site:footer", UK))?.data).toStrictEqual(CHROME_UK["site:footer"]);
    expect((await readRow("site:errors", UK))?.data).toStrictEqual(CHROME_UK["site:errors"]);
    expect(textOf(result)).toMatch(/the section changed since the plan/i);
  });

  it("fails with a report when one write fails, and the next run finishes", async () => {
    const failingOnce: RunChromeSeedDeps["openSession"] = async (databaseUrl) => {
      const session = await openChromeSeedSession(databaseUrl);

      return {
        ...session,
        writeSection: async (payload) => {
          if (payload.section === "site:leadForm" && payload.locale === UK) {
            throw new Error("Synthetic write failure");
          }

          await session.writeSection(payload);
        },
      };
    };

    const broken = await applySeed(failingOnce);

    expect(broken.isRefused).toBe(true);
    expect(textOf(broken)).toContain("site:leadForm");
    expect((await readRow("site:leadForm"))?.data).toStrictEqual(SECTION_DEFAULTS["site:leadForm"]);
    expect((await readRow("site:leadForm", UK))?.data ?? {}).toStrictEqual({});

    const finished = await applySeed();

    expect(finished.isRefused).toBe(false);
    for (const [section, words] of Object.entries(CHROME_UK)) {
      const row = (await readEveryRow()).sections.find(
        (candidate) => candidate.section === section && candidate.locale === UK,
      );

      expect(row?.data).toStrictEqual(words);
      expect(row?.isActive).toBe(true);
    }
  });
});
