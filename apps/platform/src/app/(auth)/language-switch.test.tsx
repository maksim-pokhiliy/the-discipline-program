import { fireEvent, screen, within } from "@testing-library/react";
import { RouterContext } from "next/dist/shared/lib/router-context.shared-runtime";
import { type NextRouter } from "next/router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { rememberLanguage, resetSignInMocks } from "@app/test/sign-in-mocks";
import { EMAIL, openView, show, VIEW_NAMES, VIEWS } from "@app/test/sign-in-pages";

vi.mock("next/headers", async () => (await import("@app/test/sign-in-mocks")).nextHeaders);
vi.mock("next/navigation", async () => (await import("@app/test/sign-in-mocks")).nextNavigation);
vi.mock("@repo/api-server/iam", async () => (await import("@app/test/sign-in-mocks")).iamOfPages);

const CALLBACK = "/athlete/checkout/1?a=b&c=d";

const switchOf = (name: string) => within(screen.getByRole("navigation", { name }));

const queryOf = (link: HTMLElement): [string, string][] => {
  const address = link.getAttribute("href") ?? "";

  expect(address).toMatch(/^\?/);

  return [...new URLSearchParams(address)];
};

beforeEach(() => {
  resetSignInMocks();
});

describe("the switch of a language", () => {
  it.each(VIEW_NAMES)("offers English on a Ukrainian page: %s", async (view) => {
    await openView(view);

    const links = switchOf("Змінити мову").getAllByRole("link");

    expect(links.map((link) => link.textContent)).toEqual(["English"]);
    expect(links[0]).toHaveAttribute("lang", "en");
    expect(links[0]).toHaveAttribute("hreflang", "en");
    expect(links[0]).toHaveAttribute("href", "?lang=en");
  });

  it.each(VIEW_NAMES)("offers Ukrainian on an English page: %s", async (view) => {
    await openView(view, { lang: "en" });

    const links = switchOf("Change language").getAllByRole("link");

    expect(links.map((link) => link.textContent)).toEqual(["Українська"]);
    expect(links[0]).toHaveAttribute("lang", "uk");
    expect(links[0]).toHaveAttribute("hreflang", "uk");
    expect(links[0]).toHaveAttribute("href", "?lang=uk");
  });

  it.each(VIEW_NAMES)("keeps everything the address holds: %s", async (view) => {
    await openView(view, {
      callbackUrl: CALLBACK,
      lang: ["uk", "en"],
      email: EMAIL,
      from: ["a letter", "сайт"],
      empty: "",
    });

    expect(queryOf(screen.getByRole("link", { name: "English" }))).toEqual([
      ["callbackUrl", CALLBACK],
      ["email", EMAIL],
      ["from", "a letter"],
      ["from", "сайт"],
      ["empty", ""],
      ["lang", "en"],
    ]);
  });

  it("replaces a language of the address that the page could not speak", async () => {
    rememberLanguage("en");
    await openView("the sign-in", { lang: "xx", callbackUrl: "/athlete" });

    expect(queryOf(screen.getByRole("link", { name: "Українська" }))).toEqual([
      ["callbackUrl", "/athlete"],
      ["lang", "uk"],
    ]);
  });

  it.each(VIEW_NAMES)("comes last in the order of focus: %s", async (view) => {
    const { container } = await openView(view);
    const stops = container.querySelectorAll("a[href], button, input:not([disabled])");

    expect(stops[stops.length - 1]).toHaveTextContent("English");
  });

  it("is a plain link that loads the page and is not taken over by the router", async () => {
    const push = vi.fn<NextRouter["push"]>(async () => true);
    const appRouter: NextRouter = {
      route: "/login",
      pathname: "/login",
      asPath: "/login",
      query: {},
      basePath: "",
      isLocaleDomain: false,
      isFallback: false,
      isReady: true,
      isPreview: false,
      push,
      replace: vi.fn<NextRouter["replace"]>(async () => true),
      reload: vi.fn<NextRouter["reload"]>(),
      back: vi.fn<NextRouter["back"]>(),
      forward: vi.fn<NextRouter["forward"]>(),
      prefetch: vi.fn<NextRouter["prefetch"]>(async () => undefined),
      beforePopState: vi.fn<NextRouter["beforePopState"]>(),
      events: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
    };
    const takenOver: boolean[] = [];
    const watch = (event: Event): void => {
      takenOver.push(event.defaultPrevented);
      event.preventDefault();
    };

    show(
      <RouterContext.Provider value={appRouter}>
        {await VIEWS["the sign-in"]({})}
      </RouterContext.Provider>,
    );
    window.addEventListener("click", watch);

    try {
      fireEvent.click(screen.getByRole("link", { name: "English" }));
      fireEvent.click(screen.getByRole("link", { name: "Не пам’ятаєш пароль?" }));
    } finally {
      window.removeEventListener("click", watch);
    }

    expect(takenOver).toEqual([false, true]);
    expect(push).toHaveBeenCalledTimes(1);
  });
});
