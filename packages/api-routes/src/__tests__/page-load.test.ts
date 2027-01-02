import { describe, expect, it } from "vitest";

import { isPageLoad } from "../index";

const requestWith = (headers: Record<string, string>): Request =>
  new Request("https://site.example.test/api/preview", { headers });

describe("a request that loads a page", () => {
  it.each([
    ["says document", { "sec-fetch-dest": "document" }],
    ["comes from a browser that says nothing", {}],
  ])("%s", (_name, headers: Record<string, string>) => {
    expect(isPageLoad(requestWith(headers))).toBe(true);
  });
});

describe("a request that loads no page", () => {
  it.each(["iframe", "image", "script", "empty", "object", "embed"])("says %s", (destination) => {
    expect(isPageLoad(requestWith({ "sec-fetch-dest": destination }))).toBe(false);
  });

  it.each([
    { "sec-purpose": "prefetch" },
    { "sec-purpose": "prefetch;prerender" },
    { "sec-purpose": "prefetch", "sec-fetch-dest": "document" },
    { "sec-purpose": "prefetch;prerender", "sec-fetch-dest": "document" },
  ])("is made ahead of a click: %j", (headers: Record<string, string>) => {
    expect(isPageLoad(requestWith(headers))).toBe(false);
  });
});
