import { describe, expect, it } from "vitest";

import { hasTokenInPath, maskAddress, withoutAddressSecrets } from "./address-secrets";

const TOKEN = "synthetic_token-synthetic_token-synthetic_0";
const ORIGIN = "https://platform.example.test";

describe("an address with a secret in it", () => {
  it.each([
    [`${ORIGIN}/reset-password/${TOKEN}`, `${ORIGIN}/reset-password/[token]`],
    [`GET /invite/${TOKEN}?_rsc=1`, "GET /invite/[token]?_rsc=1"],
    [`/api/auth/password-reset/${TOKEN}/consume`, "/api/auth/password-reset/[token]/consume"],
    [`/login?callbackUrl=%2Finvite%2F${TOKEN}`, "/login?callbackUrl=%2Finvite%2F[token]"],
    ["/api/revalidate?secret=synthetic&path=/", "/api/revalidate?secret=[secret]&path=/"],
    ["/api/revalidate?path=/&secret=synthetic", "/api/revalidate?path=/&secret=[secret]"],
    ["secret=synthetic&path=/", "secret=[secret]&path=/"],
  ])("%s is masked", (address, expected) => {
    expect(maskAddress(address)).toBe(expected);
  });

  it.each([
    "/reset-password/[token]",
    "/api/auth/password-reset/request",
    "/api/admin/users/01998f7e-7a53-7cc1-a0de-0f8f1f4c2b11/invite/resend",
    "/athletes?athlete=01998f7e-7a53-7cc1-a0de-0f8f1f4c2b11",
  ])("%s stays as it is", (address) => {
    expect(maskAddress(address)).toBe(address);
  });

  it("is told from one without a token", () => {
    expect(hasTokenInPath(`/invite/${TOKEN}`)).toBe(true);
    expect(hasTokenInPath("/athletes")).toBe(false);
  });
});

describe("the addresses inside an event for Sentry", () => {
  it("are masked at every depth", () => {
    const address = `/invite/${TOKEN}`;
    const event = withoutAddressSecrets({
      transaction: `GET ${address}`,
      extra: { path: address },
      spans: [{ description: address, data: { "http.target": address } }],
    });

    expect(JSON.stringify(event)).not.toContain(TOKEN);
    expect(event.spans[0]?.data["http.target"]).toBe("/invite/[token]");
  });

  it("are masked once in an event that refers to itself", () => {
    const event: { url: string; self?: object } = { url: `/invite/${TOKEN}` };

    event.self = event;

    expect(withoutAddressSecrets(event).url).toBe("/invite/[token]");
  });

  it("do not stop an event with a frozen part", () => {
    const event = { tags: Object.freeze({ path: "/athletes" }), url: `/invite/${TOKEN}` };

    expect(withoutAddressSecrets(event).url).toBe("/invite/[token]");
  });

  it("are left alone in what the SDK keeps for itself", () => {
    const sdkProcessingMetadata = { url: `/invite/${TOKEN}` };

    withoutAddressSecrets({ sdkProcessingMetadata });

    expect(sdkProcessingMetadata.url).toContain(TOKEN);
  });
});
