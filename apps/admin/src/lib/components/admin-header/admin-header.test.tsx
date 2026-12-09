import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ADMIN_NAVIGATION } from "@app/lib/config";
import { render } from "@app/test/render";

import { AdminHeader } from "./admin-header";

vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const CLIPPED_TITLE_LINE_HEIGHT = "1.2";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("AdminHeader", () => {
  describe("below the md breakpoint", () => {
    beforeEach(() => {
      vi.stubGlobal("matchMedia", (query: string) => ({
        matches: true,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }));
    });

    it(`clips the page title on one line at line height ${CLIPPED_TITLE_LINE_HEIGHT}`, () => {
      render(<AdminHeader onMenuClick={vi.fn()} navigation={ADMIN_NAVIGATION} />);
      const titleStyle = window.getComputedStyle(screen.getByRole("heading", { level: 3 }));

      expect(titleStyle.whiteSpace).toBe("nowrap");
      expect(titleStyle.lineHeight).toBe(CLIPPED_TITLE_LINE_HEIGHT);
    });
  });
});
