import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { readSignedValue, signValue } from "../index";

const SECRET = "synthetic+shared/secret=0123456789";
const PURPOSE = "synthetic-entry";
const OTHER_PURPOSE = "synthetic-pass";
const VALUE = "uk";
const NOW = new Date("2027-01-02T10:00:00.000Z");
const LIFETIME_MS = 60_000;
const END = new Date(NOW.getTime() + LIFETIME_MS);
const END_SECONDS = END.getTime() / 1_000;
const MAC_LENGTH = 43;
const TEXT_TOO_LONG = 5_000;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

const sign = (purpose = PURPOSE): string =>
  signValue({ value: VALUE, purpose, secret: SECRET, expiresAt: END });

const read = (
  signed: string,
  {
    purpose = PURPOSE,
    now = NOW,
    ...rest
  }: { purpose?: string; now?: Date; secret?: string | undefined } = {},
): string | null =>
  readSignedValue({ signed, purpose, now, secret: "secret" in rest ? rest.secret : SECRET });

const replaceAt = (text: string, index: number): string => {
  const neighbour = ALPHABET.charAt(ALPHABET.indexOf(text.charAt(index)) ^ 1);

  return `${text.slice(0, index)}${neighbour}${text.slice(index + 1)}`;
};

const swapCase = (letter: string): string =>
  letter === letter.toUpperCase() ? letter.toLowerCase() : letter.toUpperCase();

const digestOf = (encoding: "hex" | "base64url"): string =>
  createHash("sha256").update(SECRET).digest(encoding);

describe("a signed value", () => {
  it("is read back until the second of its end, and not from that second on", () => {
    const signed = sign();
    const readAt = (ms: number): string | null => read(signed, { now: new Date(ms) });

    expect(readAt(NOW.getTime())).toBe(VALUE);
    expect(readAt(END.getTime() - 1)).toBe(VALUE);
    expect(readAt(END.getTime())).toBeNull();
    expect(readAt(END.getTime() + LIFETIME_MS)).toBeNull();
  });

  it("holds letters, digits, dots, underscores and hyphens only, and not the secret", () => {
    const signed = sign();

    expect(signed).toMatch(/^[\w.-]+$/);
    expect(signed).not.toContain(SECRET);
  });

  it("is signed in another way for another purpose", () => {
    expect(sign()).not.toBe(sign(OTHER_PURPOSE));
  });
});

describe("a signed value that is refused", () => {
  it.each([
    ["for another purpose", { purpose: OTHER_PURPOSE }],
    ["with another secret", { secret: `${SECRET}0` }],
    ["where no secret is set", { secret: undefined }],
    ["where the secret is empty", { secret: "" }],
  ])("is not read %s", (_name, asked) => {
    expect(read(sign(), asked)).toBeNull();
  });

  it("is not read with an empty secret when it was signed with an empty secret", () => {
    const signed = signValue({ value: VALUE, purpose: PURPOSE, secret: "", expiresAt: END });

    expect(read(signed, { secret: "" })).toBeNull();
  });

  it.each<[name: string, alter: (signed: string) => string]>([
    ["another value", (signed) => signed.replace(VALUE, "pl")],
    ["a later end", (signed) => signed.replace(String(END_SECONDS), String(END_SECONDS + 1))],
    ["no signature", (signed) => signed.slice(0, signed.lastIndexOf("."))],
    ["an empty signature", (signed) => signed.slice(0, signed.lastIndexOf(".") + 1)],
    ["no value", (signed) => signed.slice(signed.indexOf(".") + 1)],
    ["a fourth part", (signed) => `${signed}.${VALUE}`],
    ["a space before it", (signed) => ` ${signed}`],
    ["a space after it", (signed) => `${signed} `],
    ["a line break after it", (signed) => `${signed}\n`],
  ])("is not read with %s", (_name, alter) => {
    const signed = sign();
    const altered = alter(signed);

    expect(altered).not.toBe(signed);
    expect(read(altered)).toBeNull();
  });

  it("is not read with any one character of its signature changed, the last one included", () => {
    const signed = sign();
    const places = Array.from({ length: MAC_LENGTH }, (_, index) => signed.length - 1 - index);
    const accepted = places.filter((index) => read(replaceAt(signed, index)) !== null);

    expect(accepted).toEqual([]);
    expect(signed.charAt(signed.length - 1 - MAC_LENGTH)).toBe(".");
  });

  it("is not read with the case of any one letter of its signature changed, nor of all", () => {
    const signed = sign();
    const start = signed.length - MAC_LENGTH;
    const signature = signed.slice(start);
    const letters = [...signature.matchAll(/[a-z]/gi)].map(({ index }) => start + index);
    const accepted = letters.filter((index) => {
      const swapped = swapCase(signed.charAt(index));

      return read(`${signed.slice(0, index)}${swapped}${signed.slice(index + 1)}`) !== null;
    });

    expect(read(signed)).toBe(VALUE);
    expect(letters.length).toBeGreaterThan(0);
    expect(accepted).toEqual([]);
    expect(read(`${signed.slice(0, start)}${signature.replace(/[a-z]/gi, swapCase)}`)).toBeNull();
  });

  it.each<[name: string, proof: string]>([
    ["the secret", SECRET],
    ["the digest of the secret in hex", digestOf("hex")],
    ["the digest of the secret in base64url", digestOf("base64url")],
    ["the secret in place of the signature", `${VALUE}.${END_SECONDS}.${SECRET}`],
    ["the digest in place of the signature", `${VALUE}.${END_SECONDS}.${digestOf("base64url")}`],
  ])("is not replaced by %s", (_name, proof) => {
    expect(read(proof)).toBeNull();
  });

  it.each<[name: string, text: string]>([
    ["an empty text", ""],
    ["5,000 characters", "a".repeat(TEXT_TOO_LONG)],
    ["5,000 dots", ".".repeat(TEXT_TOO_LONG)],
    ["two dots", ".."],
    ["an end that is no number", `${VALUE}.soon.${"A".repeat(MAC_LENGTH)}`],
    ["an end beyond every date", `${VALUE}.${"9".repeat(400)}.${"A".repeat(MAC_LENGTH)}`],
    ["a negative end", `${VALUE}.-1.${"A".repeat(MAC_LENGTH)}`],
    ["letters outside ASCII", "українська.1.ключ"],
    ["a broken escape", "%E0%A4%A"],
    ["a zero byte", "\u0000"],
    ["half of a surrogate pair", "\uD83C"],
  ])("is null and no error for %s", (_name, text) => {
    expect(read(text)).toBeNull();
  });
});
