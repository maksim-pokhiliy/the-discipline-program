import { type ReactElement } from "react";

import { act, render, screen } from "@testing-library/react";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installNetwork } from "@app/test/auth-network";
import { shownIn } from "@app/test/shown-words";
import { resetSignInMocks } from "@app/test/sign-in-mocks";
import { VIEW_NAMES, VIEWS } from "@app/test/sign-in-pages";

vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");

  Object.assign(globalThis, { AsyncLocalStorage });
});

vi.mock("next/headers", async () => (await import("@app/test/sign-in-mocks")).nextHeaders);
vi.mock("next/navigation", async () => (await import("@app/test/sign-in-mocks")).nextNavigation);
vi.mock("@repo/api-server/iam", async () => (await import("@app/test/sign-in-mocks")).iamOfPages);
vi.mock("@repo/mui/fonts", () => ({ fontVariables: "" }));

import RootLayout, { metadata } from "./layout";

const IN_UKRAINIAN = "Сповіщення alt+T";
const IN_ENGLISH = "Notifications alt+T";
const CABINET = <main>The cabinet of an athlete</main>;

const openInLayout = (page: ReactElement) =>
  render(<RootLayout>{page}</RootLayout>, {
    container: document,
    baseElement: document.documentElement,
  });

const regionsOfToasts = (): (string | null)[] =>
  Array.from(document.querySelectorAll("section[aria-live]")).map((region) =>
    region.getAttribute("aria-label"),
  );

beforeEach(() => {
  resetSignInMocks();
  installNetwork();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the region of the toasts", () => {
  it.each(VIEW_NAMES)("is named in the language of the page: %s", async (view) => {
    const { rerender } = openInLayout(await VIEWS[view]({}));

    expect(regionsOfToasts()).toEqual([IN_UKRAINIAN]);
    expect(shownIn(document.body)).not.toContain(IN_ENGLISH);
    expect(document.documentElement.lang).toBe("uk");

    rerender(<RootLayout>{await VIEWS[view]({ lang: "en" })}</RootLayout>);

    expect(regionsOfToasts()).toEqual([IN_ENGLISH]);
    expect(document.documentElement.lang).toBe("en");
  });

  it("is named in English in the cabinet after a Ukrainian page, and keeps its toast", async () => {
    const { rerender } = openInLayout(await VIEWS["the sign-in"]({}));

    expect(regionsOfToasts()).toEqual([IN_UKRAINIAN]);

    act(() => {
      toast.success("З поверненням");
    });

    expect(await screen.findByText("З поверненням")).toBeInTheDocument();

    rerender(<RootLayout>{CABINET}</RootLayout>);

    expect(regionsOfToasts()).toEqual([IN_ENGLISH]);
    expect(document.documentElement.lang).toBe("en");
    expect(screen.getByText("З поверненням")).toBeInTheDocument();
  });
});

describe("the root layout", () => {
  it("is English around the cabinet, with one region for the toasts", () => {
    openInLayout(CABINET);

    expect(document.documentElement.lang).toBe("en");
    expect(regionsOfToasts()).toEqual([IN_ENGLISH]);
    expect(metadata).toMatchObject({
      title: "The Discipline Program",
      description: "Coach & Athlete training platform",
    });
  });
});
