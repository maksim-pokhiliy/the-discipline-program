import { expect, it, vi } from "vitest";

import { ENTRY_PURPOSE, signProof } from "@app/test/preview";

import { GET } from "./route";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("@repo/api-server/cms", () => ({}));

it.each([
  { "sec-fetch-dest": "image" },
  { "sec-fetch-dest": "document", "sec-purpose": "prefetch" },
])(
  "the empty answer to a request that opens no page is not kept for the press that does: %j",
  async (headers: Record<string, string>) => {
    const query = new URLSearchParams({ proof: signProof({ purpose: ENTRY_PURPOSE }) });
    const response = await GET(new Request(`https://site.test/api/preview?${query}`, { headers }), {
      params: Promise.resolve({}),
    });

    expect(response.status).toBe(204);
    expect(response.headers.get("cache-control")).toBe("no-store");
  },
);
