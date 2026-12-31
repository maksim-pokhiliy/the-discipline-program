import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { answerOf, installNetwork, noAnswer } from "@app/test/auth-network";

import { postWithTimeout } from "./post-with-timeout";

const PATH = "/api/somewhere";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a POST with a timeout", () => {
  it("sends its body as JSON, gives the answer back and waits for nothing more", async () => {
    const { asked } = installNetwork({ [PATH]: answerOf(410, {}) });

    await expect(postWithTimeout(PATH, { password: "synthetic" })).resolves.toMatchObject({
      status: 410,
    });
    expect(asked).toEqual([{ method: "POST", path: PATH, body: { password: "synthetic" } }]);
    expect(fetch).toHaveBeenCalledWith(PATH, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: "synthetic" }),
      signal: expect.any(AbortSignal),
    });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("sends nothing when there is no body", async () => {
    const { asked } = installNetwork({ [PATH]: answerOf(200, {}) });

    await postWithTimeout(PATH);

    expect(asked).toEqual([{ method: "POST", path: PATH, body: "" }]);
    expect(fetch).toHaveBeenCalledWith(PATH, {
      method: "POST",
      signal: expect.any(AbortSignal),
    });
  });

  it("gives up after ten seconds", async () => {
    installNetwork({ [PATH]: noAnswer });

    const refused = expect(postWithTimeout(PATH)).rejects.toThrow("Aborted");

    await vi.advanceTimersByTimeAsync(9_999);
    expect(vi.getTimerCount()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    await refused;
  });
});
