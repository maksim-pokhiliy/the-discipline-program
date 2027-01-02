import { waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";

import { readMockNavigationCalls, resetMockNavigation, setMockSession } from "@app/test/mocks";
import { render } from "@app/test/render";
import { stubRequests } from "@app/test/request-stub";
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

import { UserDetailView } from "./index";

vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());
vi.mock("next-auth/react", async () => (await import("@app/test/mocks")).buildNextAuthMock());

const READ = `GET ${USER_ROUTE}`;
const UPDATE = `PUT ${USER_ROUTE}`;

beforeEach(() => {
  setMockSession(UserRole.ADMIN);
  resetMockNavigation();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("leads to the list after a save that ends when the form is left, and opens the user with the new address", async () => {
  const requests = stubRequests();
  const toasts = watchToasts();

  requests.reply(READ, { body: makeUserView() });

  const { rerender } = render(<UserDetailView id={USER_ID} />);

  await waitFor(() => expect(emailField()).toHaveValue(PRESENT_ADDRESS));

  const update = requests.hold(UPDATE);

  typeEmail(NEW_ADDRESS);
  await save();
  await waitFor(() => expect(requests.sentTo(UPDATE)).toHaveLength(1));
  rerender(<p>Elsewhere</p>);
  requests.reply(READ, { body: makeUserView({ email: NEW_ADDRESS }) });
  update.answer({ body: makeUpdateAnswer("SENT") });

  await waitFor(() => expect(toasts).toHaveLength(1));
  await waitFor(() => expect(readMockNavigationCalls()).toEqual({ push: ["/users"], replace: [] }));
  rerender(<UserDetailView id={USER_ID} />);

  await waitFor(() => expect(requests.sentTo(READ)).toHaveLength(2));
  await waitFor(() => expect(emailField()).toHaveValue(NEW_ADDRESS));
});
