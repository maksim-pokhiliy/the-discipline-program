import { beforeEach, describe, expect, it, vi } from "vitest";

import { clearCookies } from "@app/test/cookies";
import { openPreviewOf } from "@app/test/preview";
import { ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE } from "@app/test/site.fixtures";

import { GET } from "./route";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("@repo/api-server/cms", () => ({
  cmsLocalePublicApi: { getEnabledLocales: async () => [ENGLISH_LANGUAGE] },
  cmsLocalePreviewApi: {
    getCatalog: async () => ({
      languages: [ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE],
      previewed: UKRAINIAN_LANGUAGE,
    }),
  },
}));

beforeEach(() => {
  clearCookies();
});

describe("the public list of languages", () => {
  it("never names a language that is off, not to a browser that previews it either", async () => {
    openPreviewOf("uk");

    const response = await GET(new Request("https://site.test/api/public/locales"), {
      params: Promise.resolve({}),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([ENGLISH_LANGUAGE]);
  });
});
