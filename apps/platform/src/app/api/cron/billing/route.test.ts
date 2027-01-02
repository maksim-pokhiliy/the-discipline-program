import { inspect } from "node:util";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type * as Billing from "@repo/api-server/billing";

import { routeContext } from "@app/test/athlete-route";

type BillingRunReport = Awaited<ReturnType<typeof Billing.billingRunApi.run>>;
type CronEnv = { CRON_SECRET?: string | undefined };

const { run, baseEnv } = vi.hoisted(() => {
  const env: CronEnv = {};

  return { run: vi.fn<() => Promise<BillingRunReport>>(), baseEnv: env };
});

vi.mock("@repo/api-server/billing", () => ({ billingRunApi: { run } }));
vi.mock("@repo/env/base", () => ({ baseEnv }));

const ADDRESS = "https://platform.example.test/api/cron/billing";
const SECRET = "synthetic-cron-secret-0123456789";
const SAME_LENGTH = "synthetic-cron-secret-0123456780";
const HTTP_METHODS = ["GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"];
const PUBLIC_CACHE = /public|s-maxage|max-age=[1-9]/;

const REPORT: BillingRunReport = {
  isPaymentsAvailable: true,
  stopped: 1,
  ended: 2,
  questions: { done: 3, failed: 1, stoppedBy: null },
  charges: {
    done: 5,
    failed: 0,
    stoppedBy: "TIME",
    paid: 2,
    declined: 1,
    notTaken: 0,
    unanswered: 1,
    notCharged: 1,
  },
  refundChecks: { done: 0, failed: 0, stoppedBy: "OUTAGE" },
  orders: { done: 6, failed: 2, stoppedBy: "LIMIT" },
  notices: 1,
  reminders: 2,
  emails: { done: 4, failed: 1, stoppedBy: null },
};

const loadRoute = async () => {
  vi.resetModules();

  return import("./route");
};

const setSecret = (secret: string | undefined): void => {
  baseEnv.CRON_SECRET = secret;
  vi.stubEnv("CRON_SECRET", secret);
};

const call = async (authorization?: string): Promise<Response> => {
  const { GET } = await loadRoute();
  const headers = authorization === undefined ? {} : { authorization };

  return GET(new Request(ADDRESS, { headers }), routeContext());
};

const watchConsole = (): (() => string) => {
  const spies = (["debug", "info", "log", "warn", "error"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => undefined),
  );

  return () => inspect(spies.flatMap(({ mock }) => mock.calls));
};

let readConsole: () => string;

beforeEach(() => {
  run.mockReset().mockResolvedValue(REPORT);
  readConsole = watchConsole();
  setSecret(SECRET);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("GET /api/cron/billing with the right secret", () => {
  it("runs the billing job once and answers its counts", async () => {
    const response = await call(`Bearer ${SECRET}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(REPORT);
    expect(run).toHaveBeenCalledOnce();
  });

  it("answers every call from a run of its own and lets nobody keep the answer", async () => {
    run
      .mockResolvedValueOnce({ ...REPORT, ended: 7 })
      .mockResolvedValueOnce({ ...REPORT, ended: 8 });

    const first = await call(`Bearer ${SECRET}`);
    const second = await call(`Bearer ${SECRET}`);

    expect([first.status, second.status]).toEqual([200, 200]);
    expect([await first.json(), await second.json()]).toMatchObject([{ ended: 7 }, { ended: 8 }]);
    expect(second.headers.get("cache-control") ?? "").not.toMatch(PUBLIC_CACHE);
  });

  it("answers 500 when the run fails", async () => {
    run.mockRejectedValue(new Error("synthetic failure"));

    expect((await call(`Bearer ${SECRET}`)).status).toBe(500);
    expect(run).toHaveBeenCalledOnce();
  });
});

type Refusal = [name: string, secret: string | undefined, authorization: string | undefined];

const REFUSALS: Refusal[] = [
  ["no header", SECRET, undefined],
  ["another scheme", SECRET, `Basic ${SECRET}`],
  ["the secret without a scheme", SECRET, SECRET],
  ["a wrong value of the same length", SECRET, `Bearer ${SAME_LENGTH}`],
  ["the beginning of the secret", SECRET, `Bearer ${SECRET.slice(0, -1)}`],
  ["the secret with something after it", SECRET, `Bearer ${SECRET}0`],
  ["an empty bearer", SECRET, "Bearer "],
  ["an empty bearer when the secret is empty", "", "Bearer "],
  ["a bearer when the secret is empty", "", `Bearer ${SECRET}`],
  ["no header when no secret is set", undefined, undefined],
  ["an empty bearer when no secret is set", undefined, "Bearer "],
  ["a bearer when no secret is set", undefined, `Bearer ${SECRET}`],
  ["the word undefined when no secret is set", undefined, "Bearer undefined"],
];

describe("GET /api/cron/billing without the right secret", () => {
  it.each(REFUSALS)("answers 401 and runs nothing for %s", async (_name, secret, header) => {
    setSecret(secret);

    expect((await call(header)).status).toBe(401);
    expect(run).not.toHaveBeenCalled();
  });
});

describe("the secret of the billing job", () => {
  it.each([
    ["the counts", 200, `Bearer ${SECRET}`, REPORT],
    ["a refusal", 401, `Bearer ${SECRET}0`, REPORT],
    ["a failed run", 500, `Bearer ${SECRET}`, new Error("synthetic failure")],
  ])("is in neither the answer nor the log of %s", async (_name, status, header, outcome) => {
    run.mockImplementation(async () => {
      if (outcome instanceof Error) {
        throw outcome;
      }

      return outcome;
    });

    const response = await call(header);
    const told = `${inspect([...response.headers])} ${await response.text()} ${readConsole()}`;

    expect(response.status).toBe(status);
    expect(told).not.toContain(SECRET);
  });
});

describe("the route of the billing job", () => {
  it("handles GET alone, so Next.js answers 405 to a POST", async () => {
    const route = await loadRoute();

    expect(HTTP_METHODS.filter((method) => method in route)).toEqual(["GET"]);
  });

  it("may take 300 seconds", async () => {
    expect((await loadRoute()).maxDuration).toBe(300);
  });
});
