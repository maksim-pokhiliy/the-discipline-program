import { inspect } from "node:util";

import { vi } from "vitest";

import { logger } from "@repo/shared";

const LOG_DEPTH = 12;

export const watchLog = (): (() => string) => {
  const spies = [
    ...(["debug", "info", "warn", "error"] as const).map((method) =>
      vi.spyOn(logger, method).mockImplementation(() => undefined),
    ),
    ...(["debug", "info", "log", "warn", "error"] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    ),
  ];

  return () =>
    inspect(
      spies.flatMap((spy): unknown[][] => spy.mock.calls),
      { depth: LOG_DEPTH },
    );
};
