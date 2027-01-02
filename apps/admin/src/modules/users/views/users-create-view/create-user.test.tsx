import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";

import { clickButton, typeInto } from "@app/test/interactions";
import { readMockNavigationCalls, resetMockNavigation, setMockSession } from "@app/test/mocks";
import { render } from "@app/test/render";
import { refusal, stubRequests } from "@app/test/request-stub";
import { watchToasts } from "@app/test/toast-watch";
import { emailField, typeEmail } from "@app/test/user-form-driver";
import { makeUserView, NEW_ADDRESS } from "@app/test/user.fixtures";

import { UsersCreateView } from "./index";

vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());
vi.mock("next-auth/react", async () => (await import("@app/test/mocks")).buildNextAuthMock());

const CREATE = "POST /api/admin/users";

let requests: ReturnType<typeof stubRequests>;
let toasts: ReturnType<typeof watchToasts>;

beforeEach(() => {
  setMockSession(UserRole.ADMIN);
  resetMockNavigation();
  requests = stubRequests();
  toasts = watchToasts();
  requests.reply("GET /api/admin/users/coaches", { body: [] });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const createUser = async (address: string): Promise<void> => {
  render(<UsersCreateView />);
  typeEmail(address);
  typeInto("Name", "Aria Stone");
  await act(async () => {
    clickButton("Create User");
  });
};

describe("the form of a new user", () => {
  it("has an empty live Email field that says nothing of a change", () => {
    render(<UsersCreateView />);

    expect(emailField()).toHaveValue("");
    expect(emailField()).toBeEnabled();
    expect(emailField()).not.toHaveAttribute("readonly");
    expect(emailField()).not.toHaveAccessibleDescription();
  });

  it("refuses a malformed address under the field and sends nothing", async () => {
    await createUser("aria.example.com");

    await waitFor(() => expect(emailField()).toHaveAccessibleDescription("Invalid email"));
    expect(requests.sentTo(CREATE)).toEqual([]);
  });

  it("creates the user, says so and goes to the list", async () => {
    requests.reply(CREATE, { status: 201, body: makeUserView({ email: NEW_ADDRESS }) });
    await createUser(NEW_ADDRESS);

    await waitFor(() =>
      expect(toasts).toMatchObject([{ kind: "success", text: "User created successfully" }]),
    );
    expect(requests.sentTo(CREATE)).toMatchObject([{ email: NEW_ADDRESS, name: "Aria Stone" }]);
    await waitFor(() =>
      expect(readMockNavigationCalls()).toEqual({ push: ["/users"], replace: [] }),
    );
  });

  it("tells a taken address by a toast and leaves the field alone", async () => {
    requests.reply(
      CREATE,
      refusal(409, "ALREADY_EXISTS", "User with this email already exists", {
        details: { field: "email" },
      }),
    );
    await createUser(NEW_ADDRESS);

    await waitFor(() =>
      expect(toasts).toMatchObject([
        { kind: "error", text: "User with this email already exists" },
      ]),
    );
    expect(emailField()).not.toHaveAccessibleDescription();
    expect(emailField()).toHaveAttribute("aria-invalid", "false");
    expect(screen.getByLabelText("Name")).toHaveValue("Aria Stone");
  });
});
