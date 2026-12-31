import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";

import { typeInto } from "@app/test/interactions";
import { resetMockNavigation, setMockSession } from "@app/test/mocks";
import { render } from "@app/test/render";
import { refusal, stubRequests } from "@app/test/request-stub";
import { emailField, save, settle, typeEmail } from "@app/test/user-form-driver";
import { makeUserView, NEW_ADDRESS, USER_ROUTE } from "@app/test/user.fixtures";

import { UserDetailForm } from "./user-detail-form";

vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());
vi.mock("next-auth/react", async () => (await import("@app/test/mocks")).buildNextAuthMock());

const UPDATE = `PUT ${USER_ROUTE}`;
const EMAIL_IS_TAKEN = refusal(409, "ALREADY_EXISTS", "User with this email already exists", {
  details: { field: "email" },
});

let requests: ReturnType<typeof stubRequests>;

beforeEach(() => {
  setMockSession(UserRole.ADMIN);
  resetMockNavigation();
  requests = stubRequests();
  requests.reply(UPDATE, EMAIL_IS_TAKEN);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const saveRefusedEmail = async (): Promise<void> => {
  typeEmail(NEW_ADDRESS);
  await save();
  await waitFor(() => expect(emailField()).toHaveFocus());
};

describe("the focus after a refused email", () => {
  it("stays where the admin puts it next", async () => {
    render(<UserDetailForm user={makeUserView()} />);
    await saveRefusedEmail();

    const name = screen.getByLabelText("Name");

    await act(async () => {
      name.focus();
    });
    typeInto("Name", "Aria S.");
    await settle();

    expect(name).toHaveFocus();
  });

  it("comes back to the field when the same email is refused again", async () => {
    render(<UserDetailForm user={makeUserView()} />);
    await saveRefusedEmail();

    const secondAnswer = requests.hold(UPDATE);

    await act(async () => {
      screen.getByRole("button", { name: "Save Changes" }).focus();
    });
    await save();
    await waitFor(() => expect(emailField()).toBeDisabled());
    expect(requests.sentTo(UPDATE)).toHaveLength(2);
    await act(async () => {
      secondAnswer.answer(EMAIL_IS_TAKEN);
    });

    await waitFor(() => expect(emailField()).toHaveFocus());
    expect(emailField()).toHaveAttribute("aria-invalid", "true");
  });
});
