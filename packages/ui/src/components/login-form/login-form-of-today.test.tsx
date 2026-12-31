import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { type LoginFormData } from "@repo/contracts/iam/auth";

import { render } from "../../test/render";

import { LoginForm } from "./index";

const EMAIL = "anna@orders.test";
const PASSWORD = "synthetic-password-1";

const send = (email: string, password: string): void => {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
};

describe("the form of a sign-in without words of its own", () => {
  it("names its fields, its eye and its button in English", () => {
    const { rerender } = render(<LoginForm onSubmit={vi.fn()} />);

    fireEvent.click(screen.getByRole("button", { name: "Show password" }));

    expect(screen.getByRole("button", { name: "Hide password" })).toBeEnabled();
    expect(screen.getByLabelText("Password")).toHaveAttribute("type", "text");
    expect(screen.getByLabelText("Email")).toBeEnabled();

    rerender(<LoginForm onSubmit={vi.fn()} isLoading />);

    expect(screen.getByRole("button", { name: "Signing in..." })).toBeDisabled();
  });

  it.each([
    ["empty", "", "Password must be at least 12 characters"],
    ["of 11 characters", "a".repeat(11), "Password must be at least 12 characters"],
    ["of 129 characters", "a".repeat(129), "Password must be at most 128 characters"],
  ])(
    "tells of its errors in the words of the schema: a password that is %s",
    async (_name, password, error) => {
      const onSubmit = vi.fn<(data: LoginFormData) => void>();

      render(<LoginForm onSubmit={onSubmit} />);
      send("", password);

      expect(await screen.findByText(error)).toBeInTheDocument();
      expect(screen.getByText("Invalid email address")).toBeInTheDocument();
      expect(onSubmit).not.toHaveBeenCalled();
    },
  );

  it("leaves a malformed address to the bubble of the browser", async () => {
    const onSubmit = vi.fn<(data: LoginFormData) => void>();
    const onBubble = vi.fn<(event: Event) => void>();
    const { container } = render(<LoginForm onSubmit={onSubmit} />);

    container.addEventListener("invalid", onBubble, true);
    send("anna", PASSWORD);

    await waitFor(() => expect(onBubble).toHaveBeenCalledTimes(1));
    expect(container.querySelector("form")).not.toHaveAttribute("novalidate");
    expect(screen.queryByText("Invalid email address")).not.toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("gives what was typed", async () => {
    const onSubmit = vi.fn<(data: LoginFormData) => void>();

    render(<LoginForm onSubmit={onSubmit} />);
    send(EMAIL, PASSWORD);

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toEqual({ email: EMAIL, password: PASSWORD });
  });
});
