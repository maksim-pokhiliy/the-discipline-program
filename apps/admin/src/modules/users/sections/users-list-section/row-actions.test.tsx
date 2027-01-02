import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";
import { type AdminUserListItem } from "@repo/contracts/iam/user";

import { clickButton } from "@app/test/interactions";
import { resetMockNavigation, setMockSession } from "@app/test/mocks";
import { render } from "@app/test/render";
import { stubRequests } from "@app/test/request-stub";
import { watchToasts } from "@app/test/toast-watch";
import { makeUpdateAnswer, PRESENT_ADDRESS, USER_ID, USER_ROUTE } from "@app/test/user.fixtures";

import { UsersListSection } from "./index";

vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());
vi.mock("next-auth/react", async () => (await import("@app/test/mocks")).buildNextAuthMock());

const listed: AdminUserListItem = {
  id: USER_ID,
  email: PRESENT_ADDRESS,
  name: "Aria Stone",
  role: UserRole.COACH,
  image: null,
  timezone: "UTC",
  createdAt: new Date("2026-12-15T12:00:00.000Z"),
  hasPassword: true,
};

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

const confirm = async (name: string): Promise<void> => {
  const dialog = await screen.findByRole("dialog");

  await act(async () => {
    fireEvent.click(within(dialog).getByRole("button", { name }));
  });
};

describe("the actions of a row of the users", () => {
  it("changes a role with the role alone and says that the user is updated", async () => {
    requests.reply(`PUT ${USER_ROUTE}`, {
      body: makeUpdateAnswer("NOT_DUE", { email: PRESENT_ADDRESS, role: UserRole.ATHLETE }),
    });
    render(<UsersListSection users={[listed]} />);
    clickButton("Coach");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Athlete" }));
    await confirm("Change Role");

    await waitFor(() =>
      expect(toasts).toMatchObject([{ kind: "success", text: "User updated successfully" }]),
    );
    expect(requests.sentTo(`PUT ${USER_ROUTE}`)).toEqual([{ role: "ATHLETE" }]);
  });

  it("deletes a user and says so", async () => {
    requests.reply(`DELETE ${USER_ROUTE}`, { status: 204 });
    render(<UsersListSection users={[listed]} />);
    clickButton("Delete");
    await confirm("Delete");

    await waitFor(() =>
      expect(toasts).toMatchObject([{ kind: "success", text: "User deleted successfully" }]),
    );
    expect(requests.sentTo(`DELETE ${USER_ROUTE}`)).toHaveLength(1);
  });
});
