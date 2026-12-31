import { act, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";

import { clickButton } from "@app/test/interactions";
import { setMockSession } from "@app/test/mocks";
import { render } from "@app/test/render";
import { refusal, stubRequests } from "@app/test/request-stub";
import { watchToasts } from "@app/test/toast-watch";
import { makeUserView, USER_ROUTE } from "@app/test/user.fixtures";

import { UserDetailForm } from "../../views/user-detail-view/user-detail-form";

vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());
vi.mock("next-auth/react", async () => (await import("@app/test/mocks")).buildNextAuthMock());

const RESEND = `POST ${USER_ROUTE}/invite/resend`;
const EXPIRES_AT = "2027-01-15T12:00:00.000Z";

let requests: ReturnType<typeof stubRequests>;
let toasts: ReturnType<typeof watchToasts>;

beforeEach(() => {
  setMockSession(UserRole.ADMIN);
  requests = stubRequests();
  toasts = watchToasts();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const pressResend = async (): Promise<void> => {
  render(<UserDetailForm user={makeUserView({ hasPassword: false })} />);
  await act(async () => {
    clickButton("Resend invite");
  });
  await waitFor(() => expect(requests.sentTo(RESEND)).toHaveLength(1));
};

describe("Resend invite", () => {
  it("warns for ten seconds that the letter was not confirmed", async () => {
    requests.reply(RESEND, { body: { expiresAt: EXPIRES_AT, letter: "NOT_CONFIRMED" } });
    await pressResend();

    await waitFor(() =>
      expect(toasts).toEqual([
        {
          kind: "warning",
          text: "A new invite link is ready, but we could not confirm that the letter went out. Wait a minute, then press “Resend invite” again.",
          duration: 10_000,
        },
      ]),
    );
    expect(screen.getByRole("button", { name: "Resend invite" })).toBeEnabled();
  });

  it("says until when the link lives after a letter that went", async () => {
    requests.reply(RESEND, { body: { expiresAt: EXPIRES_AT, letter: "SENT" } });
    await pressResend();

    await waitFor(() =>
      expect(toasts).toMatchObject([
        {
          kind: "success",
          text: expect.stringMatching(/^Invite resent — expires at Jan 15, 2027, \d/),
        },
      ]),
    );
  });

  it.each([
    {
      kind: "the server's sentence",
      message: "User already has a password",
      text: "User already has a password",
    },
    { kind: "its own sentence without one", message: "", text: "Failed to resend invite" },
  ])("tells a refusal by $kind", async ({ message, text }) => {
    requests.reply(RESEND, refusal(409, "ALREADY_EXISTS", message));
    await pressResend();

    await waitFor(() => expect(toasts).toMatchObject([{ kind: "error", text }]));
  });
});
