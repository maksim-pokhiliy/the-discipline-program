import { waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";

import { type PageSearchParams } from "@app/lib/server/page-language";
import { installNetwork, SESSION, sessionOf } from "@app/test/auth-network";
import { submitForm } from "@app/test/fill-form";
import { rememberLanguage, resetSignInMocks, router } from "@app/test/sign-in-mocks";
import { EMAIL, openView } from "@app/test/sign-in-pages";

vi.mock("next/headers", async () => (await import("@app/test/sign-in-mocks")).nextHeaders);
vi.mock("next/navigation", async () => (await import("@app/test/sign-in-mocks")).nextNavigation);
vi.mock("@repo/api-server/iam", async () => (await import("@app/test/sign-in-mocks")).iamOfPages);

const CHECKOUT = "/athlete/checkout/clz00000000000000000ord1";
const WITH_QUERY = "/athlete/checkout/1?a=b&c=d";
const PASSWORD = "synthetic-password-1";

const placeAfterSignIn = async (query: PageSearchParams): Promise<string[]> => {
  const { container } = await openView("the sign-in", query);

  submitForm(container, { email: EMAIL, passwords: [PASSWORD] });
  await waitFor(() => expect(router.replace).toHaveBeenCalledTimes(1));

  return router.replace.mock.calls.map(([place]) => place);
};

beforeEach(() => {
  resetSignInMocks();
  installNetwork();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the way back after a sign-in", () => {
  it.each([
    ["on the first visit from a Ukrainian order", { callbackUrl: CHECKOUT, lang: "uk" }, null],
    ["on the first visit from an English order", { callbackUrl: CHECKOUT, lang: "en" }, null],
    ["on a repeated visit in Ukrainian", { callbackUrl: CHECKOUT }, "uk"],
    ["on a repeated visit in English", { callbackUrl: CHECKOUT }, "en"],
  ])("leads to the order: %s", async (_name, query, cookie) => {
    rememberLanguage(cookie);

    expect(await placeAfterSignIn(query)).toEqual([CHECKOUT]);
  });

  it("keeps the query of the address it leads to", async () => {
    expect(await placeAfterSignIn({ lang: "uk", callbackUrl: WITH_QUERY })).toEqual([WITH_QUERY]);
  });

  it("is the first one when the address repeats it", async () => {
    expect(await placeAfterSignIn({ callbackUrl: [CHECKOUT, "/coach"] })).toEqual([CHECKOUT]);
  });
});

describe("a way back that is refused", () => {
  it.each([
    ["//elsewhere.test/athlete"],
    ["https://elsewhere.test/athlete"],
    ["/admin"],
    [["https://elsewhere.test", CHECKOUT]],
    [""],
  ])("leads home: %j", async (callbackUrl) => {
    expect(await placeAfterSignIn({ callbackUrl, lang: "uk" })).toEqual(["/athlete"]);
  });

  it("leads a coach to the home of a coach", async () => {
    installNetwork({ [SESSION]: sessionOf(UserRole.COACH) });

    expect(await placeAfterSignIn({})).toEqual(["/coach"]);
  });
});
