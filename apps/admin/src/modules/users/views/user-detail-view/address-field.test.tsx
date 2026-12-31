import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";

import { typeInto } from "@app/test/interactions";
import { readMockNavigationCalls, resetMockNavigation, setMockSession } from "@app/test/mocks";
import { render } from "@app/test/render";
import { refusal, stubRequests } from "@app/test/request-stub";
import { watchToasts } from "@app/test/toast-watch";
import { emailField, save, typeEmail } from "@app/test/user-form-driver";
import {
  makeUpdateAnswer,
  makeUserView,
  NEW_ADDRESS,
  PRESENT_ADDRESS,
  USER_ID,
  USER_ROUTE,
} from "@app/test/user.fixtures";

import { UserDetailForm } from "./user-detail-form";

import { UserDetailView } from "./index";

vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());
vi.mock("next-auth/react", async () => (await import("@app/test/mocks")).buildNextAuthMock());

const CHANGE_NOTE =
  "If you change the email, the person is signed out and gets a letter at the new address.";
const TAKEN = "Another account already uses this email";
const UPDATE = `PUT ${USER_ROUTE}`;
const ADDRESS_TAKEN = refusal(409, "ALREADY_EXISTS", "User with this email already exists", {
  details: { field: "email" },
});

let requests: ReturnType<typeof stubRequests>;
let toasts: ReturnType<typeof watchToasts>;

beforeEach(() => {
  setMockSession(UserRole.ADMIN);
  resetMockNavigation();
  requests = stubRequests();
  toasts = watchToasts();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the Email field of a user's form", () => {
  it("shows that the user is loading before there is a form", () => {
    requests.hold(`GET ${USER_ROUTE}`);
    render(<UserDetailView id={USER_ID} />);

    expect(screen.getByText("Loading user...")).toBeInTheDocument();
    expect(screen.queryByLabelText("Email")).toBeNull();
  });

  it("holds the address for an admin, is live and says what a change does", () => {
    render(<UserDetailForm user={makeUserView()} />);

    expect(emailField()).toHaveValue(PRESENT_ADDRESS);
    expect(emailField()).toBeEnabled();
    expect(emailField()).not.toHaveAttribute("readonly");
    expect(emailField()).toHaveAttribute("aria-invalid", "false");
    expect(emailField()).toHaveAccessibleDescription(CHANGE_NOTE);
  });

  it("stays readable for a head coach, who cannot change it and is told nothing of a change", () => {
    setMockSession(UserRole.HEAD_COACH);
    render(<UserDetailForm user={makeUserView()} />);

    expect(emailField()).toHaveValue(PRESENT_ADDRESS);
    expect(emailField()).toBeEnabled();
    expect(emailField()).toHaveAttribute("readonly");
    expect(emailField()).not.toHaveAccessibleDescription();
    expect(screen.queryByRole("button", { name: "Save Changes" })).toBeNull();
    expect(screen.getByText("Only an ADMIN can change user records.")).toBeInTheDocument();
  });
});

describe("an address of a wrong shape", () => {
  it.each([
    { kind: "malformed", address: "aria.example.com", sentence: "Invalid email" },
    { kind: "empty", address: "", sentence: "Invalid email" },
    {
      kind: "too long",
      address: `${"a".repeat(309)}@example.com`,
      sentence: "String must contain at most 320 character(s)",
    },
  ])("is refused under the field when it is $kind, and nothing is sent", async (row) => {
    render(<UserDetailForm user={makeUserView()} />);
    typeEmail(row.address);
    await save();

    await waitFor(() => expect(emailField()).toHaveAccessibleDescription(row.sentence));
    expect(emailField()).toHaveAttribute("aria-invalid", "true");
    expect(requests.sentTo(UPDATE)).toEqual([]);
    expect(toasts).toEqual([]);
  });

  it("gets the focus as the first wrong field", async () => {
    render(<UserDetailForm user={makeUserView()} />);
    typeEmail("aria.example.com");
    typeInto("Name", "x".repeat(121));
    await save();

    await waitFor(() => expect(emailField()).toHaveFocus());
    expect(screen.getByLabelText("Name")).toHaveAttribute("aria-invalid", "true");
  });
});

describe("an address that another account uses", () => {
  const saveTakenAddress = async (): Promise<void> => {
    requests.reply(UPDATE, ADDRESS_TAKEN);
    render(<UserDetailForm user={makeUserView()} />);
    typeInto("Name", "Aria S.");
    typeEmail(NEW_ADDRESS);
    screen.getByRole("button", { name: "Save Changes" }).focus();
    await save();
    await waitFor(() => expect(requests.sentTo(UPDATE)).toHaveLength(1));
  };

  it("is refused under the field, without a toast, and he stays with what he typed", async () => {
    await saveTakenAddress();

    await waitFor(() => expect(emailField()).toHaveAccessibleDescription(TAKEN));
    expect(emailField()).toHaveAttribute("aria-invalid", "true");
    expect(toasts).toEqual([]);
    expect(emailField()).toHaveValue(NEW_ADDRESS);
    expect(screen.getByLabelText("Name")).toHaveValue("Aria S.");
    expect(readMockNavigationCalls()).toEqual({ push: [], replace: [] });
  });

  it("brings the focus to the field once the saving is over", async () => {
    await saveTakenAddress();

    await waitFor(() => expect(emailField()).toHaveFocus());
    expect(emailField()).toBeEnabled();
    expect(emailField()).toHaveAccessibleDescription(TAKEN);
  });

  it("loses the refusal at the next edit and gets the line back", async () => {
    await saveTakenAddress();
    await screen.findByText(TAKEN);
    await act(async () => {
      typeEmail("aria.s@example.com");
    });

    await waitFor(() => expect(emailField()).toHaveAccessibleDescription(CHANGE_NOTE));
    expect(emailField()).toHaveAttribute("aria-invalid", "false");
    expect(screen.queryByText(TAKEN)).toBeNull();
  });
});

describe("another refusal of the server", () => {
  it("puts an issue at the address under the field, without a toast", async () => {
    requests.reply(
      UPDATE,
      refusal(400, "VALIDATION_ERROR", "Validation failed", {
        issues: [{ path: "email", message: "Invalid email" }],
      }),
    );
    render(<UserDetailForm user={makeUserView()} />);
    typeEmail(NEW_ADDRESS);
    await save();

    await waitFor(() => expect(emailField()).toHaveAccessibleDescription("Invalid email"));
    expect(emailField()).toHaveAttribute("aria-invalid", "true");
    expect(toasts).toEqual([]);
    expect(readMockNavigationCalls()).toEqual({ push: [], replace: [] });
  });

  it("does not blame the address for a conflict that names no field", async () => {
    requests.reply(UPDATE, refusal(409, "ALREADY_EXISTS", "A HEAD_COACH already exists"));
    render(<UserDetailForm user={makeUserView()} />);
    typeEmail(NEW_ADDRESS);
    await save();
    await waitFor(() => expect(toasts).toHaveLength(1));

    await waitFor(() => expect(emailField()).toHaveAccessibleDescription(CHANGE_NOTE));
    expect(emailField()).toHaveAttribute("aria-invalid", "false");
    expect(emailField()).toHaveValue(NEW_ADDRESS);
    expect(toasts).toMatchObject([{ kind: "error", text: "A HEAD_COACH already exists" }]);
  });

  it.each([
    {
      kind: "a conflict that names no field",
      reply: refusal(409, "ALREADY_EXISTS", "A HEAD_COACH already exists"),
      text: "A HEAD_COACH already exists",
    },
    {
      kind: "a refused right",
      reply: refusal(403, "FORBIDDEN", "Admin role required"),
      text: "Admin role required",
    },
    {
      kind: "an error without a sentence of its own",
      reply: refusal(500, "INTERNAL_SERVER_ERROR", ""),
      text: "Failed to update user",
    },
  ])("is one toast for $kind, and he stays with what he typed", async ({ reply, text }) => {
    requests.reply(UPDATE, reply);
    render(<UserDetailForm user={makeUserView()} />);
    typeInto("Name", "Aria S.");
    await save();

    await waitFor(() => expect(toasts).toMatchObject([{ kind: "error", text }]));
    expect(screen.getByLabelText("Name")).toHaveValue("Aria S.");
    expect(readMockNavigationCalls()).toEqual({ push: [], replace: [] });
  });

  it("tells a change that gave way after the client's own repeats", async () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    requests.reply(
      UPDATE,
      refusal(503, "SERVICE_UNAVAILABLE", "User operation timed out, please retry"),
    );
    render(<UserDetailForm user={makeUserView()} />);
    typeInto("Name", "Aria S.");
    await save();

    await waitFor(
      () =>
        expect(toasts).toMatchObject([
          { kind: "error", text: "User operation timed out, please retry" },
        ]),
      { timeout: 8_000 },
    );
    expect(readMockNavigationCalls()).toEqual({ push: [], replace: [] });
  });
});

describe("a form that is being saved", () => {
  it("is locked as a whole and cannot be saved twice", async () => {
    const update = requests.hold(UPDATE);

    render(<UserDetailForm user={makeUserView()} />);
    typeInto("Name", "Aria S.");
    await save();
    await waitFor(() => expect(requests.sentTo(UPDATE)).toHaveLength(1));

    const button = screen.getByRole("button", { name: /Save Changes/ });

    expect(emailField()).toBeDisabled();
    expect(screen.getByLabelText("Name")).toBeDisabled();
    expect(button).toBeDisabled();
    expect(screen.getByRole("progressbar")).toBeInTheDocument();

    await act(async () => {
      button.click();
    });
    expect(requests.sentTo(UPDATE)).toHaveLength(1);

    await act(async () => {
      update.answer({ body: makeUpdateAnswer("NOT_DUE", { email: PRESENT_ADDRESS }) });
    });
    await waitFor(() => expect(readMockNavigationCalls().push).toEqual(["/users"]));
  });
});
