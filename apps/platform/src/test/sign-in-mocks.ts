import { vi } from "vitest";

import { type InviteToken } from "@repo/contracts/iam/invite-token";

export const TOKEN = "synthetic-token-of-a-link-0123456789-abcdefg";
export const LANGUAGE_COOKIE = "tdp-lang";

let chosenLanguage: string | null = null;

export const rememberLanguage = (code: string | null): void => {
  chosenLanguage = code;
};

const cookiesOfRequest = () =>
  chosenLanguage === null ? [] : [{ name: LANGUAGE_COOKIE, value: chosenLanguage }];

const cookieStore = {
  get: (name: string) => cookiesOfRequest().find((cookie) => cookie.name === name),
  getAll: () => cookiesOfRequest(),
  has: (name: string) => cookiesOfRequest().some((cookie) => cookie.name === name),
};

export const nextHeaders = {
  cookies: async () => cookieStore,
  headers: async () =>
    new Headers({
      cookie: cookiesOfRequest()
        .map(({ name, value }) => `${name}=${value}`)
        .join("; "),
    }),
};

export const router = {
  refresh: vi.fn<() => void>(),
  push: vi.fn<(href: string) => void>(),
  replace: vi.fn<(href: string) => void>(),
  prefetch: vi.fn<(href: string) => void>(),
  back: vi.fn<() => void>(),
  forward: vi.fn<() => void>(),
};

export const nextNavigation = {
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/",
};

export const validateInvite = vi.fn<(token: string) => Promise<InviteToken>>();
export const canAskForLetter = vi.fn<(token: string) => Promise<boolean>>();
export const validateReset = vi.fn<(token: string) => Promise<{ email: string }>>();

export const iamOfPages = {
  iamInviteTokenApi: { validate: validateInvite, canAskForLetter },
  iamPasswordResetApi: { validate: validateReset },
};

export const resetSignInMocks = (): void => {
  rememberLanguage(null);
  Object.values(router).forEach((move) => move.mockReset());
  validateInvite.mockReset();
  canAskForLetter.mockReset();
  validateReset.mockReset();
};
