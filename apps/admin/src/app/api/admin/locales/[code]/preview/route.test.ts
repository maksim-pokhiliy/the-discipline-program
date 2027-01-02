import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readSignedValue, setRateLimiter } from "@repo/api-routes";
import { type LocaleCode, type PublicLocale } from "@repo/contracts/cms/locale";
import { UserRole } from "@repo/contracts/iam/auth";
import { logger } from "@repo/shared";

import { watchLog } from "@app/test/watch-log";

type PreviewCatalog = { languages: PublicLocale[]; previewed: PublicLocale | null };

const { baseEnv, getCatalog, getServerSession } = vi.hoisted(() => {
  const env: { NEXT_PUBLIC_MARKETING_URL: string; REVALIDATE_SECRET?: string | undefined } = {
    NEXT_PUBLIC_MARKETING_URL: "https://site.example.test",
  };

  return {
    baseEnv: env,
    getCatalog: vi.fn<(code: LocaleCode) => Promise<PreviewCatalog>>(),
    getServerSession: vi.fn<() => Promise<unknown>>(),
  };
});

vi.mock("next-auth/next", () => ({ getServerSession }));
vi.mock("@app/lib/server/auth", async () => {
  const { createAuthWrappers } = await import("@repo/api-routes/auth");

  return createAuthWrappers({ providers: [] });
});
vi.mock("@repo/api-server/cms", () => ({ cmsLocalePreviewApi: { getCatalog } }));
vi.mock("@repo/env/base", () => ({ baseEnv }));

import { GET } from "./route";

const SECRET = "synthetic-shared-secret-0123456789";
const SITE = "https://site.example.test";
const ADMIN = "https://admin.example.com";
const NOW = new Date("2027-01-02T10:00:00.000Z");
const MINUTE_MS = 60_000;
const ENTRY_PURPOSE = "locale-preview-entry";
const PASS_PURPOSE = "locale-preview-pass";
const FAILED = "/languages?preview=failed";

const ENGLISH = { code: "en", name: "English" };
const UKRAINIAN = { code: "uk", name: "Українська" };
const OFF: PreviewCatalog = { languages: [ENGLISH, UKRAINIAN], previewed: UKRAINIAN };
const ON: PreviewCatalog = { languages: [ENGLISH, UKRAINIAN], previewed: null };
const GONE: PreviewCatalog = { languages: [ENGLISH], previewed: null };

const signInAs = (role: UserRole | null): void => {
  getServerSession.mockResolvedValue(role === null ? null : { user: { id: "admin-1", role } });
};

const press = (code = "uk"): Promise<Response> =>
  GET(new Request(`${ADMIN}/api/admin/locales/${code}/preview`), {
    params: Promise.resolve({ code }),
  });

const countAs = (isAllowed: boolean): void => {
  setRateLimiter({
    check: async (_key, limit, windowMs) => ({
      allowed: isAllowed,
      limit,
      remaining: 0,
      resetAt: Date.now() + windowMs,
    }),
  });
};

const leadsTo = (response: Response): string => response.headers.get("location") ?? "";

const expectLed = async (response: Response): Promise<void> => {
  const told = `${JSON.stringify([...response.headers])} ${await response.text()}`;

  expect(response.status).toBe(303);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.get("content-type") ?? "").not.toContain("json");
  expect(told).not.toContain('"error"');
  expect(told).not.toContain(SECRET);
};

const readProof = (proof: string, now: Date, purpose = ENTRY_PURPOSE): string | null =>
  readSignedValue({ signed: proof, purpose, secret: SECRET, now });

let readLog: () => string;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  readLog = watchLog();
  countAs(true);
  signInAs(UserRole.ADMIN);
  getCatalog.mockReset().mockResolvedValue(OFF);
  baseEnv.REVALIDATE_SECRET = SECRET;
});

afterEach(() => {
  expect(readLog()).not.toContain(SECRET);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the link Preview of a language that is off", () => {
  it.each([UserRole.ADMIN, UserRole.HEAD_COACH])(
    "leads %s to the entry of the site with a ticket for that language",
    async (role) => {
      signInAs(role);

      const response = await press();

      await expectLed(response);

      const { origin, pathname, searchParams } = new URL(leadsTo(response), ADMIN);

      expect([origin, pathname]).toEqual([SITE, "/api/preview"]);
      expect([...searchParams.keys()]).toEqual(["proof"]);
      expect(readProof(searchParams.get("proof") ?? "", NOW)).toBe("uk");
      expect(getCatalog).toHaveBeenCalledExactlyOnceWith("uk");
      expect(readLog()).not.toContain(searchParams.get("proof"));
    },
  );

  it("gives a ticket that is good for one minute and for the entry alone", async () => {
    const response = await press();

    await expectLed(response);

    const proof = new URL(leadsTo(response), ADMIN).searchParams.get("proof") ?? "";
    const readAfter = (ms: number): string | null => readProof(proof, new Date(NOW.getTime() + ms));

    expect(readAfter(MINUTE_MS - 1)).toBe("uk");
    expect(readAfter(MINUTE_MS)).toBeNull();
    expect(readProof(proof, NOW, PASS_PURPOSE)).toBeNull();
  });

  it.each([undefined, ""])(
    "leads back to the languages while the secret is %j, and the log says why",
    async (secret) => {
      baseEnv.REVALIDATE_SECRET = secret;

      const response = await press();

      await expectLed(response);
      expect(leadsTo(response)).toBe("/languages?preview=not-set-up");
      expect(vi.mocked(logger.warn).mock.calls.map(([message]) => message)).toEqual([
        "admin.locale_preview.not_set_up",
      ]);
    },
  );
});

describe("the link Preview of a language that is on by now", () => {
  it.each([
    { code: "uk", secret: SECRET, path: "/uk" },
    { code: "uk", secret: undefined, path: "/uk" },
    { code: "en", secret: SECRET, path: "/" },
    { code: "en", secret: undefined, path: "/" },
  ])(
    "leads to its public page without a ticket: $path, $secret",
    async ({ code, secret, path }) => {
      getCatalog.mockResolvedValue(ON);
      baseEnv.REVALIDATE_SECRET = secret;

      const response = await press(code);

      await expectLed(response);
      expect(new URL(leadsTo(response), ADMIN).href).toBe(`${SITE}${path}`);
    },
  );
});

describe("the link Preview of English while the catalog is empty", () => {
  it.each([
    ["with the secret", SECRET],
    ["without the secret", undefined],
  ])("leads to the public home page without a ticket, %s", async (_name, secret) => {
    getCatalog.mockResolvedValue({ languages: [], previewed: null });
    baseEnv.REVALIDATE_SECRET = secret;

    const response = await press("en");

    await expectLed(response);
    expect(new URL(leadsTo(response), ADMIN).href).toBe(`${SITE}/`);
  });
});

describe("the link Preview of a language that is gone", () => {
  it.each([SECRET, undefined])("leads back to the languages with the secret %s", async (secret) => {
    getCatalog.mockResolvedValue(GONE);
    baseEnv.REVALIDATE_SECRET = secret;

    const response = await press();

    await expectLed(response);
    expect(leadsTo(response)).toBe("/languages?preview=gone");
  });
});

describe("the link Preview without the right to it", () => {
  it.each([null, UserRole.ATHLETE, UserRole.COACH])(
    "leads to the sign-in and reads no language: %s",
    async (role) => {
      signInAs(role);

      const response = await press();

      await expectLed(response);
      expect(leadsTo(response)).toBe("/login?callbackUrl=%2F");
      expect(getCatalog).not.toHaveBeenCalled();
    },
  );
});

describe("the link Preview that cannot be answered", () => {
  it("leads back to the languages when the database fails", async () => {
    getCatalog.mockRejectedValue(new Error("Synthetic database failure"));

    const response = await press();

    await expectLed(response);
    expect(leadsTo(response)).toBe(FAILED);
  });

  it("leads back to the languages over the limit", async () => {
    countAs(false);

    const response = await press();

    await expectLed(response);
    expect(leadsTo(response)).toBe(FAILED);
    expect(getCatalog).not.toHaveBeenCalled();
  });

  it.each(["UK", "u", "nope"])(
    "leads back to the languages for a code that is none: %s",
    async (code) => {
      const response = await press(code);

      await expectLed(response);
      expect(leadsTo(response)).toBe(FAILED);
      expect(getCatalog).not.toHaveBeenCalled();
    },
  );
});
