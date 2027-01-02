import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { answerOf, installNetwork, SIGN_IN, wrongCredentials } from "@app/test/auth-network";
import { submitForm } from "@app/test/fill-form";
import { resetSignInMocks, router } from "@app/test/sign-in-mocks";
import { EMAIL, openView } from "@app/test/sign-in-pages";

vi.mock("next/headers", async () => (await import("@app/test/sign-in-mocks")).nextHeaders);
vi.mock("next/navigation", async () => (await import("@app/test/sign-in-mocks")).nextNavigation);
vi.mock("@repo/api-server/iam", async () => (await import("@app/test/sign-in-mocks")).iamOfPages);

const UNREACHABLE = "Не вдалося зв’язатися із сервером. Перевір інтернет і спробуй ще раз.";
const WRONG = "Неправильний email або пароль";

const refusedWith = (error: string) =>
  answerOf(401, {
    url: `${window.location.origin}/api/auth/error?${new URLSearchParams({ error }).toString()}`,
  });

const signInAnd = async (answer: ReturnType<typeof answerOf>): Promise<HTMLElement> => {
  installNetwork({ [SIGN_IN]: answer });

  const { container } = await openView("the sign-in");

  submitForm(container, { email: EMAIL, passwords: ["synthetic-password-1"] });

  return screen.findByRole("alert");
};

beforeEach(() => {
  resetSignInMocks();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a sign-in that the server refuses", () => {
  it("blames the address and the password only when they are wrong", async () => {
    expect(await signInAnd(wrongCredentials)).toHaveTextContent(WRONG);
  });

  it.each([
    "Configuration",
    "Can't reach database server at the address of a database",
    "AccessDenied",
  ])("does not blame them for a failure of the server: %s", async (error) => {
    const alert = await signInAnd(refusedWith(error));

    expect(alert).toHaveTextContent(UNREACHABLE);
    expect(alert).not.toHaveTextContent(WRONG);
    expect(router.replace).not.toHaveBeenCalled();
  });
});
