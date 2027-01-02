import { beforeEach, describe, expect, it, vi } from "vitest";

import { type PublicLocale } from "@repo/contracts/cms/locale";

import { requirePageLocale, resolvePageLocale } from "@app/lib/site/server";
import { failureOf, isNotFoundSignal } from "@app/test/next-signals";
import { ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE } from "@app/test/site.fixtures";

const { getEnabledLocales } = vi.hoisted(() => ({
  getEnabledLocales: vi.fn<() => Promise<PublicLocale[]>>(),
}));

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("@repo/api-server/cms", () => ({
  cmsLocalePublicApi: { getEnabledLocales },
  cmsPagesPublicApi: { getSitePage: vi.fn() },
}));

const NEVER_ASKED = ["en", "UK", "u", "nope", "faq", "api", ""];
const catalogFailure = new Error("Synthetic catalog failure");

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  getEnabledLocales.mockReset().mockResolvedValue([ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE]);
});

describe("requirePageLocale", () => {
  it("gives the code of an enabled language", async () => {
    await expect(requirePageLocale("uk")).resolves.toBe("uk");
  });

  it.each(NEVER_ASKED)("answers not found for %j and never asks the catalog", async (segment) => {
    const failure = await failureOf(() => requirePageLocale(segment));

    expect(isNotFoundSignal(failure), String(failure)).toBe(true);
    expect(getEnabledLocales).not.toHaveBeenCalled();
  });

  it("answers not found for a well-formed code that is not enabled", async () => {
    getEnabledLocales.mockResolvedValue([ENGLISH_LANGUAGE]);

    const failure = await failureOf(() => requirePageLocale("uk"));

    expect(isNotFoundSignal(failure), String(failure)).toBe(true);
    expect(getEnabledLocales).toHaveBeenCalled();
  });

  it("fails with the catalog's own failure when the catalog cannot be read", async () => {
    getEnabledLocales.mockRejectedValue(catalogFailure);

    expect(await failureOf(() => requirePageLocale("uk"))).toBe(catalogFailure);
  });
});

describe("resolvePageLocale", () => {
  it("gives the code of an enabled language", async () => {
    await expect(resolvePageLocale("uk")).resolves.toBe("uk");
  });

  it.each([...NEVER_ASKED, "pl"])("gives English for %j", async (segment) => {
    await expect(resolvePageLocale(segment)).resolves.toBe("en");
  });

  it("gives English when the catalog cannot be read", async () => {
    getEnabledLocales.mockRejectedValue(catalogFailure);

    await expect(resolvePageLocale("uk")).resolves.toBe("en");
  });
});
