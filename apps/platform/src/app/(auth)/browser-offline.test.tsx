import { act, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { installNetwork, noNetwork, PROVIDERS } from "@app/test/auth-network";
import { submitForm } from "@app/test/fill-form";
import { resetSignInMocks } from "@app/test/sign-in-mocks";
import { EMAIL, openView } from "@app/test/sign-in-pages";

vi.mock("next/headers", async () => (await import("@app/test/sign-in-mocks")).nextHeaders);
vi.mock("next/navigation", async () => (await import("@app/test/sign-in-mocks")).nextNavigation);
vi.mock("@repo/api-server/iam", async () => (await import("@app/test/sign-in-mocks")).iamOfPages);

const REQUEST_OF_A_LETTER = "/api/auth/password-reset/request";

beforeEach(() => {
  resetSignInMocks();
  installNetwork({ [PROVIDERS]: noNetwork, [REQUEST_OF_A_LETTER]: noNetwork });
});

afterEach(() => {
  act(() => {
    window.dispatchEvent(new Event("online"));
  });
  vi.unstubAllGlobals();
});

describe("a browser that knows it is offline", () => {
  it("does not leave the sign-in waiting", async () => {
    const { container } = await openView("the sign-in");

    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    submitForm(container, { email: EMAIL, passwords: ["synthetic-password-1"] });

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Не вдалося зв’язатися із сервером. Перевір інтернет і спробуй ще раз.",
    );
    expect(screen.getByRole("button", { name: "Увійти" })).toBeEnabled();
  });

  it("does not leave the request of a letter waiting", async () => {
    const { container } = await openView("the forgotten password");

    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    submitForm(container, { email: EMAIL });

    expect(await screen.findByText("Щось пішло не так. Спробуй ще раз.")).toBeInTheDocument();
  });
});
