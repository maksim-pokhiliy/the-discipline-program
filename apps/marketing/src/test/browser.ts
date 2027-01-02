import { vi } from "vitest";

const DEFAULT_WIDTH_PX = 1440;
const WIDTH_LIMIT = /\((min|max)-width:\s*([\d.]+)px\)/g;

let widthPx = DEFAULT_WIDTH_PX;

const isMatching = (query: string): boolean => {
  const limits = [...query.matchAll(WIDTH_LIMIT)];

  return (
    limits.length > 0 &&
    limits.every(([, edge, value]) =>
      edge === "min" ? widthPx >= Number(value) : widthPx <= Number(value),
    )
  );
};

const matchMedia = (media: string): MediaQueryList => ({
  media,
  matches: isMatching(media),
  onchange: null,
  addListener: () => undefined,
  removeListener: () => undefined,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
  dispatchEvent: () => false,
});

class SilentIntersectionObserver implements IntersectionObserver {
  readonly root = null;
  readonly rootMargin = "";
  readonly thresholds: readonly number[] = [];

  disconnect(): void {
    return undefined;
  }

  observe(): void {
    return undefined;
  }

  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }

  unobserve(): void {
    return undefined;
  }
}

class SilentResizeObserver implements ResizeObserver {
  disconnect(): void {
    return undefined;
  }

  observe(): void {
    return undefined;
  }

  unobserve(): void {
    return undefined;
  }
}

export const setViewportWidth = (px: number = DEFAULT_WIDTH_PX): void => {
  widthPx = px;
};

export const installBrowserStubs = (): void => {
  vi.stubGlobal("matchMedia", matchMedia);
  vi.stubGlobal("IntersectionObserver", SilentIntersectionObserver);
  vi.stubGlobal("ResizeObserver", SilentResizeObserver);
};
