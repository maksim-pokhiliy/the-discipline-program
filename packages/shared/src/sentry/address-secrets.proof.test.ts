import { describe, expect, it } from "vitest";

import { maskAddress, withoutAddressSecrets } from "./address-secrets";

const PROOF = "uk.1798900000.synthetic_mark-synthetic_mark-synthetic_mark";
const SITE = "https://site.example.test";

describe("an address with the proof of a preview in it", () => {
  it.each([
    ["as the first parameter", `/api/preview?proof=${PROOF}`, "/api/preview?proof=[secret]"],
    ["as a later parameter", `/api/preview?x=1&proof=${PROOF}`, "/api/preview?x=1&proof=[secret]"],
    ["in a bare query", `proof=${PROOF}`, "proof=[secret]"],
    [
      "inside a longer text",
      `GET ${SITE}/api/preview?proof=${PROOF} answered 403`,
      `GET ${SITE}/api/preview?proof=[secret] answered 403`,
    ],
    [
      "before another parameter",
      `/api/preview?proof=${PROOF}&x=1`,
      "/api/preview?proof=[secret]&x=1",
    ],
    ["before a hash", `/api/preview?proof=${PROOF}#top`, "/api/preview?proof=[secret]#top"],
    [
      "beside a secret",
      `/api/preview?secret=synthetic&proof=${PROOF}`,
      "/api/preview?secret=[secret]&proof=[secret]",
    ],
  ])("is masked %s", (_name, address, expected) => {
    expect(maskAddress(address)).toBe(expected);
  });

  it("is masked at every depth of an event for Sentry", () => {
    const address = `${SITE}/api/preview?proof=${PROOF}`;
    const event = withoutAddressSecrets({
      request: { url: address, query_string: `proof=${PROOF}` },
      breadcrumbs: [{ data: { to: address } }],
      spans: [{ description: `GET ${address}`, data: { "http.target": address } }],
    });

    expect(JSON.stringify(event)).not.toContain(PROOF);
    expect(event.request.query_string).toBe("proof=[secret]");
  });

  it.each(["waterproof=x", "/shop?waterproof=x", "/shop?a=1&waterproof=x", "/proof/x"])(
    "is not seen where there is none: %s",
    (address) => {
      expect(maskAddress(address)).toBe(address);
    },
  );
});
