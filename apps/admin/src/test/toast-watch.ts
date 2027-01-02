import { type ReactNode } from "react";

import { toast, type ExternalToast } from "sonner";
import { vi } from "vitest";

type ShownToast = { kind: string; text: ReactNode; duration: number | undefined };

const TOAST_KINDS = ["success", "error", "warning", "info", "message"] as const;

export const watchToasts = (): ShownToast[] => {
  const shown: ShownToast[] = [];

  for (const kind of TOAST_KINDS) {
    vi.spyOn(toast, kind).mockImplementation(
      (text: ReactNode | (() => ReactNode), options?: ExternalToast) => {
        shown.push({
          kind,
          text: typeof text === "function" ? text() : text,
          duration: options?.duration,
        });

        return "toast";
      },
    );
  }

  return shown;
};
