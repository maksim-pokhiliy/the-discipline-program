import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MarketingHeader } from "@app/lib/components/layout";
import { setViewportWidth } from "@app/test/browser";
import { PHONE_WIDTH_PX } from "@app/test/language-switch";
import { setMockAddress } from "@app/test/mocks";
import { stayOnThePage } from "@app/test/queries";
import { renderOnSite } from "@app/test/render";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

let release: () => void;

beforeEach(() => {
  setViewportWidth(PHONE_WIDTH_PX);
  setMockAddress("/");
  release = stayOnThePage();
});

afterEach(() => {
  release();
});

describe("the drawer", () => {
  it("closes when a link in it is chosen", async () => {
    renderOnSite(<MarketingHeader />);
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    fireEvent.click(screen.getByRole("link", { name: "About" }));

    await waitFor(() => {
      expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    });
  });
});
