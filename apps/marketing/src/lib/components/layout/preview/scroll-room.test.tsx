import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MarketingHeader } from "@app/lib/components/layout";
import { readStrip, renderPreviewedSite } from "@app/test/preview-frame";
import { renderOnSite } from "@app/test/render";
import { styleOf } from "@app/test/styles";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const readScrollRoom = (): string | undefined =>
  styleOf(document.documentElement, "scroll-padding-top");

describe("the room a page keeps at its top when it scrolls to an element", () => {
  it("is as high as the strip during a preview, so that the strip covers nothing focused", () => {
    renderPreviewedSite();

    expect(readStrip()).toBeInTheDocument();
    expect(readScrollRoom()).toEqual(expect.stringContaining("var(--preview-strip-height"));
  });

  it("is not there for a visitor", () => {
    renderOnSite(<MarketingHeader />);

    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(readScrollRoom()).toBeUndefined();
  });
});
