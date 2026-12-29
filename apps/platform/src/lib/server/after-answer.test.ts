import type * as NextServer from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { logger } from "@repo/shared";

type Task = () => Promise<unknown>;

const next = vi.hoisted(() => ({ isInRequest: true, scheduled: [] as (() => unknown)[] }));

vi.mock("next/server", async (importOriginal) => {
  const original = await importOriginal<typeof NextServer>();

  return {
    ...original,
    after: (task: () => unknown) =>
      next.isInRequest ? void next.scheduled.push(task) : original.after(task),
  };
});

import { afterAnswer } from "./after-answer";

const warnings: string[] = [];

beforeEach(() => {
  next.isInRequest = true;
  next.scheduled.length = 0;
  warnings.length = 0;
  vi.spyOn(logger, "warn").mockImplementation((message) => {
    warnings.push(message);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("afterAnswer", () => {
  it("leaves the task to Next, which starts it after the answer", async () => {
    const task = vi.fn<Task>().mockResolvedValue(undefined);

    afterAnswer(task);

    const startedBefore = task.mock.calls.length;

    for (const scheduled of next.scheduled) {
      await scheduled();
    }

    expect({ startedBefore, startedAfter: task.mock.calls.length, warnings }).toEqual({
      startedBefore: 0,
      startedAfter: 1,
      warnings: [],
    });
  });

  it("warns outside a request of Next, leaves the task and does not throw", () => {
    const task = vi.fn<Task>().mockResolvedValue(undefined);

    next.isInRequest = false;

    expect(() => afterAnswer(task)).not.toThrow();
    expect(warnings).toEqual(["billing.email.not_scheduled"]);
    expect(task).not.toHaveBeenCalled();
  });
});
