import { isSameSecret } from "./same-secret";

const BEARER_PREFIX = "Bearer ";

export const isBearerAuthorized = (header: string | null, secret: string | undefined): boolean => {
  if (!secret || header === null || !header.startsWith(BEARER_PREFIX)) {
    return false;
  }

  return isSameSecret(header.slice(BEARER_PREFIX.length), secret);
};
