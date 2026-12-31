import { inspect } from "node:util";

import { vi } from "vitest";

import { logger } from "@repo/shared";

import { defaultMonitoring } from "../infrastructure/monitoring";

const LOGGER_LEVELS = ["debug", "info", "warn", "error"] as const;
const CONSOLE_LEVELS = ["debug", "info", "log", "warn", "error"] as const;

export type LoggedLine = {
  level: (typeof LOGGER_LEVELS)[number];
  event: string;
  data: unknown;
};

export type AllLogged = {
  lines: LoggedLine[];
  linesOf: (...events: string[]) => LoggedLine[];
  text: () => string;
  leaksOf: (...secrets: (string | null | undefined)[]) => string[];
};

const isText = (value: string | null | undefined): value is string =>
  value !== null && value !== undefined && value !== "";

export const watchAllLogged = (): AllLogged => {
  const lines: LoggedLine[] = [];
  const everything: unknown[] = [];

  for (const level of LOGGER_LEVELS) {
    vi.spyOn(logger, level).mockImplementation((event, data) => {
      lines.push({ level, event, data });
      everything.push({ level, event, data });
    });
  }

  for (const level of CONSOLE_LEVELS) {
    vi.spyOn(console, level).mockImplementation((...parts: unknown[]) => {
      everything.push(parts);
    });
  }

  vi.spyOn(defaultMonitoring, "captureException").mockImplementation((error, context) => {
    everything.push({ error, context });

    return "captured";
  });

  const text = (): string =>
    everything.map((entry) => inspect(entry, { depth: Infinity, showHidden: true })).join("\n");

  return {
    lines,
    linesOf: (...events) => lines.filter(({ event }) => events.includes(event)),
    text,
    leaksOf: (...secrets) => {
      const said = text().toLowerCase();

      return secrets.filter(isText).filter((secret) => said.includes(secret.toLowerCase()));
    },
  };
};
