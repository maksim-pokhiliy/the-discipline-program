import { ROLE_HOMES, type UserRole } from "@repo/contracts/iam/auth";

import { AUTH_ROUTES } from "../constants";

const DEFAULT_ALLOWED_PREFIXES = Array.from(
  new Set([...Object.values(ROLE_HOMES), AUTH_ROUTES.LOGIN]),
);

const PLACEHOLDER_ORIGINS = ["https://own-site.invalid", "https://same-site.invalid"];

const readPathOn = (raw: string, base: string): string | null => {
  try {
    const { origin, pathname } = new URL(raw, base);

    return origin === base && !pathname.startsWith("//") ? pathname : null;
  } catch {
    return null;
  }
};

const readOwnPath = (raw: string): string | null => {
  const [path = null, samePath = null] = PLACEHOLDER_ORIGINS.map((base) => readPathOn(raw, base));

  return path === samePath ? path : null;
};

const isAllowedPrefix = (path: string, allowedPrefixes: readonly string[]): boolean =>
  allowedPrefixes.some(
    (prefix) => path === prefix || path === `${prefix}/` || path.startsWith(`${prefix}/`),
  );

type ValidateCallbackUrlOptions = {
  allowedRoles?: readonly UserRole[];
  allowedPrefixes?: readonly string[];
};

export const validateCallbackUrl = (
  raw: string | null | undefined,
  options: ValidateCallbackUrlOptions = {},
): string | null => {
  if (!raw?.startsWith("/")) {
    return null;
  }

  const path = readOwnPath(raw);

  if (path === null) {
    return null;
  }

  if (path === "/") {
    return raw;
  }

  const allowedPrefixes =
    options.allowedPrefixes ??
    (options.allowedRoles
      ? Array.from(
          new Set([...options.allowedRoles.map((role) => ROLE_HOMES[role]), AUTH_ROUTES.LOGIN]),
        )
      : DEFAULT_ALLOWED_PREFIXES);

  return isAllowedPrefix(path, allowedPrefixes) ? raw : null;
};
