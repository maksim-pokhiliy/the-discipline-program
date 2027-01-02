import { act, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { setMockAddress } from "@app/test/mocks";
import { renderOnSite } from "@app/test/render";

import { PreviewFrame } from "./index";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const readHeight = (): string =>
  document.documentElement.style.getPropertyValue("--preview-strip-height");

const observers: RecordingResizeObserver[] = [];

class RecordingResizeObserver implements ResizeObserver {
  readonly observed = new Set<Element>();
  readonly disconnect = vi.fn<() => void>(() => this.observed.clear());
  readonly #callback: ResizeObserverCallback;

  constructor(callback: ResizeObserverCallback) {
    this.#callback = callback;
    observers.push(this);
  }

  observe(element: Element): void {
    this.observed.add(element);
  }

  unobserve(element: Element): void {
    this.observed.delete(element);
  }

  report(element: Element): void {
    if (this.observed.has(element)) {
      this.#callback([], this);
    }
  }
}

beforeEach(() => {
  observers.length = 0;
  setMockAddress("/uk");
});

it("the page knows the height of the strip while the strip is there, and no longer", () => {
  const { rerender, unmount } = renderOnSite(<p>The site itself</p>);

  vi.stubGlobal("ResizeObserver", RecordingResizeObserver);
  rerender(
    <PreviewFrame language="Ukrainian" locale="uk">
      <p>The site itself</p>
    </PreviewFrame>,
  );

  const strip = screen.getByRole("region", { name: "Language preview" });

  for (const height of [40, 75.5]) {
    vi.spyOn(strip, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 320, height));
    act(() => observers.forEach((observer) => observer.report(strip)));

    expect(readHeight()).toBe(`${height}px`);
  }

  unmount();

  expect(readHeight()).toBe("");
  expect(observers).toHaveLength(1);
  expect(observers[0]?.disconnect).toHaveBeenCalledOnce();
});
