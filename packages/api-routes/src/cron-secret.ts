import { timingSafeEqual } from "node:crypto";

const BEARER_PREFIX = "Bearer ";

export const isCronAuthorized = (header: string | null, secret: string | undefined): boolean => {
  if (!secret || header === null || !header.startsWith(BEARER_PREFIX)) {
    return false;
  }

  const provided = Buffer.from(header.slice(BEARER_PREFIX.length));
  const expected = Buffer.from(secret);

  return provided.length === expected.length && timingSafeEqual(provided, expected);
};
