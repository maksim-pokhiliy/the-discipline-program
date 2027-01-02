import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { watchLog } from "@app/test/watch-log";

const { runRetentionSweep, baseEnv } = vi.hoisted(() => {
  const env: { CRON_SECRET?: string | undefined } = {};

  return { runRetentionSweep: vi.fn<() => Promise<unknown>>(), baseEnv: env };
});

vi.mock("@repo/api-server/retention", () => ({ runRetentionSweep }));
vi.mock("@repo/env/base", () => ({ baseEnv }));

import { GET } from "./route";

const SECRET = "synthetic-cron-secret-0123456789";
const SAME_LENGTH = "synthetic-cron-secret-0123456780";
const RESULT = { deleted: 3 };

const call = (authorization?: string): Promise<Response> =>
  GET(
    new Request("https://admin.example.com/api/cron/retention", {
      headers: authorization === undefined ? {} : { authorization },
    }),
    { params: Promise.resolve({}) },
  );

let readLog: () => string;

beforeEach(() => {
  baseEnv.CRON_SECRET = SECRET;
  runRetentionSweep.mockReset().mockResolvedValue(RESULT);
  readLog = watchLog();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("GET /api/cron/retention", () => {
  it("runs the sweep once and answers its result to the right secret", async () => {
    const response = await call(`Bearer ${SECRET}`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(RESULT);
    expect(runRetentionSweep).toHaveBeenCalledOnce();
  });

  it.each([
    ["no header", SECRET, undefined],
    ["another scheme", SECRET, `Basic ${SECRET}`],
    ["the secret without a scheme", SECRET, SECRET],
    ["a wrong value of the same length", SECRET, `Bearer ${SAME_LENGTH}`],
    ["a shorter value", SECRET, `Bearer ${SECRET.slice(0, -1)}`],
    ["a longer value", SECRET, `Bearer ${SECRET}0`],
    ["an empty bearer while the secret is empty", "", "Bearer "],
    ["a bearer while no secret is set", undefined, `Bearer ${SECRET}`],
    ["the word undefined while no secret is set", undefined, "Bearer undefined"],
  ])("answers 401 and runs nothing for %s", async (_name, secret, authorization) => {
    baseEnv.CRON_SECRET = secret;

    const response = await call(authorization);

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      error: { code: "UNAUTHORIZED", message: "Invalid cron secret" },
    });
    expect(runRetentionSweep).not.toHaveBeenCalled();
  });

  it("answers 500 when the sweep fails", async () => {
    runRetentionSweep.mockRejectedValue(new Error("Synthetic sweep failure"));

    expect((await call(`Bearer ${SECRET}`)).status).toBe(500);
  });

  it.each([
    ["a result", `Bearer ${SECRET}`],
    ["a refusal", `Bearer ${SECRET}0`],
  ])("tells the secret neither in the answer nor in the log of %s", async (_name, header) => {
    const response = await call(header);

    expect(await response.text()).not.toContain(SECRET);
    expect(readLog()).not.toContain(SECRET);
  });
});
