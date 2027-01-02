import { createHash, timingSafeEqual } from "node:crypto";

const digestOf = (text: string): Buffer => createHash("sha256").update(text).digest();

export const isSameSecret = (provided: string, expected: string): boolean =>
  timingSafeEqual(digestOf(provided), digestOf(expected));
