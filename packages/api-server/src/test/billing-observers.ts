import { inspect } from "node:util";

import { vi } from "vitest";

import { logger } from "@repo/shared";

import { defaultMonitoring } from "../infrastructure/monitoring";

const LEVELS = ["info", "warn", "error", "debug"] as const;

type LogLine = { level: (typeof LEVELS)[number]; message: string; data: unknown };

export type BillingObservers = {
  lines: LogLine[];
  reports: unknown[];
  linesOf: (message: string) => LogLine[];
};

export const textOf = (value: unknown): string => inspect(value, { depth: Infinity });

export const observeBilling = (): BillingObservers => {
  const lines: LogLine[] = [];
  const reports: unknown[] = [];

  for (const level of LEVELS) {
    vi.spyOn(logger, level).mockImplementation((message, data) => {
      lines.push({ level, message, data });
    });
  }

  vi.spyOn(defaultMonitoring, "captureException").mockImplementation((error, context) => {
    reports.push({ error, context });

    return "captured";
  });

  return { lines, reports, linesOf: (message) => lines.filter((line) => line.message === message) };
};
