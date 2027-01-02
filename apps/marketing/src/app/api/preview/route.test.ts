import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { logger } from "@repo/shared";

import { readPreviewedCode } from "@app/lib/site/server";
import { clearCookies, setCookie } from "@app/test/cookies";
import {
  ENTRY_PURPOSE,
  NEVER_SIGNED,
  openPreviewOf,
  PASS_PURPOSE,
  PREVIEW_COOKIE,
  readSetCookies,
  signProof,
  watchLog,
  wronglySigned,
} from "@app/test/preview";

import { GET } from "./route";

const { baseEnv, databaseRead } = vi.hoisted(() => {
  const env: { [name: string]: string | undefined; REVALIDATE_SECRET?: string | undefined } = {
    NEXT_PUBLIC_APP_URL: "https://site.test",
    NEXT_PUBLIC_MARKETING_URL: "https://site.test",
  };

  return { baseEnv: env, databaseRead: vi.fn<() => Promise<never>>() };
});

vi.mock("@repo/env/base", () => ({ baseEnv }));
vi.mock("@repo/api-server/cms", () => ({
  cmsLocalePublicApi: { getEnabledLocales: databaseRead },
  cmsLocalePreviewApi: { getCatalog: databaseRead },
  cmsPagesPublicApi: { getSitePage: databaseRead, getPageSeo: databaseRead },
  cmsPagesPreviewApi: { getSitePage: databaseRead, getPageSeo: databaseRead },
}));

const SECRET = "test-revalidation-secret";
const NOW = new Date("2027-01-02T10:00:00.000Z");
const MINUTE_MS = 60_000;
const SECOND_MS = 1_000;
const EIGHT_HOURS_SECONDS = 28_800;
const REFUSAL =
  "This preview link does not work. It is good for one minute: go back to Languages in the admin and press Preview again. If that does not help, the admin and the site do not share the same secret (docs/DEPLOY.md).";

const REFUSED_PROOFS = [...NEVER_SIGNED, ...wronglySigned(ENTRY_PURPOSE, PASS_PURPOSE)];

type Visit = { headers?: Record<string, string>; protocol?: "http" | "https" };

const visit = (
  query: string,
  { headers = {}, protocol = "https" }: Visit = {},
): Promise<Response> =>
  GET(new Request(`${protocol}://site.test/api/preview${query}`, { headers }), {
    params: Promise.resolve({}),
  });

const queryOf = (proof: string): string => `?proof=${encodeURIComponent(proof)}`;

const signTicket = (): string => signProof({ purpose: ENTRY_PURPOSE, msLeft: MINUTE_MS });

const expectRefused = async (response: Response): Promise<void> => {
  expect(response.status).toBe(403);
  expect(response.headers.get("content-type")?.toLowerCase()).toBe("text/plain; charset=utf-8");
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(response.headers.getSetCookie()).toEqual([]);
  expect(await response.text()).toBe(REFUSAL);
};

let readLog: () => string;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  clearCookies();
  databaseRead.mockReset();
  baseEnv.REVALIDATE_SECRET = SECRET;
  readLog = watchLog();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("the entry to a preview with a good ticket", () => {
  it("leads to the home page of the language and reads no database", async () => {
    const response = await visit(queryOf(signTicket()), {
      headers: { "sec-fetch-dest": "document" },
    });

    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/uk");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(databaseRead).not.toHaveBeenCalled();
  });

  it("works in a browser that does not say what it loads", async () => {
    const response = await visit(queryOf(signTicket()));

    expect(response.status).toBe(303);
    expect(readSetCookies(response)).toHaveLength(1);
  });

  it("gives one cookie of this host for 8 hours, out of reach of scripts and of embeds", async () => {
    const [cookie, ...others] = readSetCookies(await visit(queryOf(signTicket())));

    expect(cookie?.name).toBe(PREVIEW_COOKIE);
    expect(others).toEqual([]);
    expect(cookie?.attributes.get("path")).toBe("/");
    expect(cookie?.attributes.get("max-age")).toBe(String(EIGHT_HOURS_SECONDS));
    expect(cookie?.attributes.get("samesite")?.toLowerCase()).toBe("lax");
    expect(cookie?.attributes.has("httponly")).toBe(true);
    expect(cookie?.attributes.has("domain")).toBe(false);
  });

  it.each([
    { protocol: "https" as const, isSecure: true },
    { protocol: "http" as const, isSecure: false },
  ])("marks the cookie as secure over $protocol: $isSecure", async ({ protocol, isSecure }) => {
    const [cookie] = readSetCookies(await visit(queryOf(signTicket()), { protocol }));

    expect(cookie?.attributes.has("secure")).toBe(isSecure);
  });

  it("opens the language for 8 hours and not a second longer", async () => {
    const [cookie] = readSetCookies(await visit(queryOf(signTicket())));

    setCookie(PREVIEW_COOKIE, cookie?.value ?? "");

    await expect(readPreviewedCode()).resolves.toBe("uk");

    vi.setSystemTime(NOW.getTime() + (EIGHT_HOURS_SECONDS - 1) * SECOND_MS);

    await expect(readPreviewedCode()).resolves.toBe("uk");

    vi.setSystemTime(NOW.getTime() + EIGHT_HOURS_SECONDS * SECOND_MS);

    await expect(readPreviewedCode()).resolves.toBeNull();
  });

  it("opens the preview a second time inside the minute of the ticket", async () => {
    const query = queryOf(signTicket());

    expect((await visit(query)).status).toBe(303);

    vi.setSystemTime(NOW.getTime() + MINUTE_MS - SECOND_MS);

    expect((await visit(query)).status).toBe(303);
  });

  it("repeats neither the ticket nor the secret, and logs neither them nor the cookie", async () => {
    const ticket = signTicket();
    const response = await visit(queryOf(ticket));
    const [cookie] = readSetCookies(response);
    const answer = `${JSON.stringify([...response.headers])} ${await response.text()}`;

    expect(logger.info).toHaveBeenCalledExactlyOnceWith(
      "marketing.preview.opened",
      expect.objectContaining({ locale: "uk" }),
    );
    expect(cookie?.value).toMatch(/^uk\./);
    expect(answer).not.toContain(ticket);
    expect(answer).not.toContain(SECRET);
    expect(readLog()).not.toContain(ticket);
    expect(readLog()).not.toContain(cookie?.value);
    expect(readLog()).not.toContain(SECRET);
  });
});

describe("the entry to a preview with a ticket that is refused", () => {
  it.each(REFUSED_PROOFS)("answers one sentence for %s", async (_name, make) => {
    await expectRefused(await visit(queryOf(make())));
  });

  it.each(["", "?proof="])("answers the same sentence for the query %j", async (query) => {
    await expectRefused(await visit(query));
  });

  it("answers the same sentence from the minute's end on", async () => {
    const query = queryOf(signTicket());

    vi.setSystemTime(NOW.getTime() + MINUTE_MS);

    await expectRefused(await visit(query));
  });

  it.each([undefined, ""])(
    "answers the same sentence while the secret of the site is %j",
    async (secret) => {
      const query = queryOf(signTicket());

      baseEnv.REVALIDATE_SECRET = secret;

      await expectRefused(await visit(query));
    },
  );

  it("leaves a preview that is on as it is", async () => {
    openPreviewOf("uk");

    await expectRefused(await visit(queryOf("uk.1.altered")));
    await expect(readPreviewedCode()).resolves.toBe("uk");
  });
});

describe("the entry to a preview that is not opened as a page", () => {
  it.each([
    { "sec-fetch-dest": "iframe" },
    { "sec-fetch-dest": "image" },
    { "sec-fetch-dest": "empty" },
    { "sec-fetch-dest": "document", "sec-purpose": "prefetch" },
    { "sec-fetch-dest": "document", "sec-purpose": "prefetch;prerender" },
  ])("starts nothing: %j", async (headers: Record<string, string>) => {
    const response = await visit(queryOf(signTicket()), { headers });

    expect(response.status).toBe(204);
    expect(await response.text()).toBe("");
    expect(response.headers.getSetCookie()).toEqual([]);
  });
});

describe("the log of a refused entry", () => {
  it("has one line for a proof that is no good, without the proof", async () => {
    const proof = "uk.9999999999.synthetic-made-up-mark";

    await visit(queryOf(proof));

    expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
      "marketing.preview.refused",
      expect.objectContaining({ hasSecret: true }),
    );
    expect(readLog()).not.toContain(proof);
    expect(readLog()).not.toContain(SECRET);
  });

  it.each(["", "?proof=", "?proof=uk.9999999999.synthetic-made-up-mark"])(
    "has one line for the query %j while the site has no secret",
    async (query) => {
      baseEnv.REVALIDATE_SECRET = undefined;

      await visit(query);

      expect(logger.warn).toHaveBeenCalledExactlyOnceWith(
        "marketing.preview.refused",
        expect.objectContaining({ hasSecret: false }),
      );
    },
  );

  it.each(["", "?proof=", "?x=1"])(
    "has no line for the query %j while the site has the secret",
    async (query) => {
      expect((await visit(query)).status).toBe(403);
      expect(readLog()).toBe("");
    },
  );
});
