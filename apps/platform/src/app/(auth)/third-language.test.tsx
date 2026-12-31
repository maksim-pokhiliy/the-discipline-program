import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { readPageLanguage } from "@app/lib/server/page-language";
import type * as Sets from "@app/lib/words/sets";
import { installNetwork } from "@app/test/auth-network";
import { submitForm } from "@app/test/fill-form";
import { askProxy, cookieOf, ORIGIN } from "@app/test/proxy-requests";
import { LANGUAGE_COOKIE, rememberLanguage, resetSignInMocks } from "@app/test/sign-in-mocks";
import { METADATA, openView, VIEW_NAMES, type ViewName } from "@app/test/sign-in-pages";

vi.mock("next/headers", async () => (await import("@app/test/sign-in-mocks")).nextHeaders);
vi.mock("next/navigation", async () => (await import("@app/test/sign-in-mocks")).nextNavigation);
vi.mock("@repo/api-server/iam", async () => (await import("@app/test/sign-in-mocks")).iamOfPages);
vi.mock("@app/lib/words/sets", async (importOriginal) => {
  const original = await importOriginal<typeof Sets>();
  const { pl } = await import("@app/test/polish-set");

  return { ...original, PAGE_SETS: { ...original.PAGE_SETS, pl } };
});

const LINES: Record<ViewName, string> = {
  "the sign-in": "Twoja dyscyplina decyduje o sukcesie.",
  "the forgotten password": "Podaj adres, a wyślemy link.",
  "the invitation": "Ustaw hasło, aby aktywować konto.",
  "the dead link with a new letter": "Mógł wygasnąć.",
  "the dead invitation": "Zaproszenie mogło wygasnąć.",
  "the reset": "Wybierz nowe hasło.",
  "the dead reset link": "Link mógł już zostać użyty.",
};

const languagesOf = (name: string) =>
  within(screen.getByRole("navigation", { name }))
    .getAllByRole("link")
    .map((link) => [link.textContent, link.getAttribute("hreflang"), link.getAttribute("href")]);

beforeEach(() => {
  resetSignInMocks();
  installNetwork();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a third language that only brought its words", () => {
  it.each(VIEW_NAMES)("is spoken by the page and is offered with the others: %s", async (view) => {
    const { unmount } = await openView(view, { lang: "pl" });

    expect(screen.getByText(LINES[view])).toBeInTheDocument();
    expect(document.documentElement.lang).toBe("pl");
    expect(languagesOf("Zmień język")).toEqual([
      ["English", "en", "?lang=en"],
      ["Українська", "uk", "?lang=uk"],
    ]);
    unmount();

    await openView(view, { lang: "uk" });

    expect(languagesOf("Змінити мову")).toEqual([
      ["English", "en", "?lang=en"],
      ["Polski", "pl", "?lang=pl"],
    ]);
  });

  it("is accepted from the address and from the browser", async () => {
    const polish = { code: "pl", tag: "pl-PL" };

    expect(await readPageLanguage(Promise.resolve({ lang: "pl" }))).toEqual(polish);

    rememberLanguage("pl");

    expect(await readPageLanguage(Promise.resolve({}))).toEqual(polish);
  });

  it("counts by its own plural forms", async () => {
    const { container } = await openView("the sign-in", { lang: "pl" });

    submitForm(container, { email: "", passwords: [""] });

    expect(await screen.findByText("Hasło musi mieć co najmniej 12 znaków")).toBeInTheDocument();
  });

  it.each(Object.entries(METADATA))("describes the document: %s", async (...route) => {
    const [, metadataOf] = route;

    expect(await metadataOf({ lang: "pl" })).toMatchObject({ description: "Platforma treningowa" });
  });

  it("is carried to the sign-in and remembered", async () => {
    const turnedAway = await askProxy("/athlete?lang=pl");

    expect(turnedAway.headers.get("location")).toBe(
      `${ORIGIN}/login?callbackUrl=%2Fathlete&lang=pl`,
    );
    expect(cookieOf(turnedAway, LANGUAGE_COOKIE)?.value).toBe("pl");
    expect(cookieOf(await askProxy("/login?lang=pl"), LANGUAGE_COOKIE)?.value).toBe("pl");
  });
});
