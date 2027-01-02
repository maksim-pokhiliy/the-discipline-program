import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { z } from "zod";

import { type cmsPagesPublicApi } from "@repo/api-server/cms";
import {
  type getAboutPageResponseSchema,
  type getFaqPageResponseSchema,
} from "@repo/contracts/cms/pages";

import { pageHandler } from "./page-handler";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("@repo/api-server/cms", () => ({ cmsPagesPublicApi: {} }));

type ReaderFor<TSchema extends z.ZodTypeAny> = Parameters<typeof pageHandler<TSchema>>[1];

const schema = z.object({ hero: z.string(), servedLocales: z.object({ hero: z.string() }) });

describe("pageHandler", () => {
  it("reads in the language it is given and drops a key the schema does not name", async () => {
    const handler = pageHandler(schema, async (locale) => {
      const stored = { hero: "Hero", servedLocales: { hero: locale }, internal: "secret" };

      return stored;
    });

    expect(await handler("uk")).toStrictEqual({ hero: "Hero", servedLocales: { hero: "uk" } });
  });

  it("passes on the failure of its reader", async () => {
    const failure = new Error("Synthetic reader failure");

    await expect(pageHandler(schema, () => Promise.reject(failure))("uk")).rejects.toBe(failure);
  });

  it("takes a reader only with the schema that describes its answer", () => {
    expectTypeOf<typeof cmsPagesPublicApi.getAboutPage>().toExtend<
      ReaderFor<typeof getAboutPageResponseSchema>
    >();
    expectTypeOf<typeof cmsPagesPublicApi.getFaqPage>().not.toExtend<
      ReaderFor<typeof getAboutPageResponseSchema>
    >();
    expectTypeOf<typeof cmsPagesPublicApi.getAboutPage>().not.toExtend<
      ReaderFor<typeof getFaqPageResponseSchema>
    >();
  });
});
