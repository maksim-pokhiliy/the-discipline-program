import { describe, expect, it } from "vitest";

import { readSignedValue, signValue } from "../index";

const SECRET = "synthetic-shared-secret-0123456789";
const PURPOSE = "synthetic-entry";
const END_SECONDS = 1_798_900_000;
const END_MS = END_SECONDS * 1_000;
const SIGNED_ELSEWHERE = "uk.1798900000.5euUvGwCRncw8uh7tg8OAThzN3vHNSGZmlEW6wJEV9Q";

describe("the form two deployments agree on", () => {
  it("is the value, its end in seconds and a MAC under the key of its purpose", () => {
    const expiresAt = new Date(END_MS);

    expect(signValue({ value: "uk", purpose: PURPOSE, secret: SECRET, expiresAt })).toBe(
      SIGNED_ELSEWHERE,
    );
  });

  it("is read when another program has signed it", () => {
    const now = new Date(END_MS - 1);

    expect(
      readSignedValue({ signed: SIGNED_ELSEWHERE, purpose: PURPOSE, secret: SECRET, now }),
    ).toBe("uk");
  });

  it("rounds an end inside a second down, so that nothing lives longer than asked", () => {
    const expiresAt = new Date(END_MS + 999);
    const signed = signValue({ value: "uk", purpose: PURPOSE, secret: SECRET, expiresAt });

    expect(
      readSignedValue({ signed, purpose: PURPOSE, secret: SECRET, now: new Date(END_MS) }),
    ).toBeNull();
  });
});
