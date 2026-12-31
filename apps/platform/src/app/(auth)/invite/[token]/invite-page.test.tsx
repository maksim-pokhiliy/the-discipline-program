import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type InviteToken } from "@repo/contracts/iam/invite-token";
import { GoneError } from "@repo/errors";

import { render } from "@app/test/render";

const { validate, canAskForLetter } = vi.hoisted(() => ({
  validate: vi.fn<(token: string) => Promise<InviteToken>>(),
  canAskForLetter: vi.fn<(token: string) => Promise<boolean>>(),
}));

vi.mock("@repo/api-server/iam", () => ({ iamInviteTokenApi: { validate, canAskForLetter } }));
vi.mock("next/headers", async () => (await import("@app/test/sign-in-mocks")).nextHeaders);
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

import InvitePage from "./page";

const TOKEN = "synthetic-token-of-a-link-0123456789-abcdefg";
const TODAYS_WORDS = [
  "Invite no longer valid",
  "This invite link may have expired or already been used.",
  "Please contact your coach to request a new invite.",
  "Go to login",
];
const NEW_BUTTON = "Send a new letter";

const open = async () =>
  render(
    await InvitePage({
      params: Promise.resolve({ token: TOKEN }),
      searchParams: Promise.resolve({ lang: "en" }),
    }),
  );

const wordsBesideTheSwitch = (page: HTMLElement): string | null => {
  const copy = page.cloneNode(true);

  if (copy instanceof HTMLElement) {
    copy.querySelectorAll("nav").forEach((languages) => languages.remove());
  }

  return copy.textContent;
};

beforeEach(() => {
  validate.mockReset().mockRejectedValue(new GoneError("This invite link is no longer valid"));
  canAskForLetter.mockReset().mockResolvedValue(false);
});

describe("the page of a link", () => {
  it("offers a new letter when the link is dead and may bring one", async () => {
    canAskForLetter.mockResolvedValue(true);

    const { container } = await open();

    expect(screen.queryByRole("button", { name: NEW_BUTTON })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "This link no longer works",
    );
    expect(TODAYS_WORDS.filter((words) => container.textContent?.includes(words))).toEqual([]);
    expect(canAskForLetter).toHaveBeenCalledWith(TOKEN);
  });

  it("is today's, word for word, when the link is dead and may bring none", async () => {
    const { container } = await open();

    expect(wordsBesideTheSwitch(container)).toBe(TODAYS_WORDS.join(""));
    expect(screen.getByRole("link", { name: "Go to login" })).toHaveAttribute("href", "/login");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("is today's form when the link is alive", async () => {
    validate.mockResolvedValue({
      email: "anna@orders.test",
      recipientName: "Anna",
      expiresAt: new Date(Date.now() + 90 * 60_000),
    });
    await open();

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Welcome, Anna");
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Set password and continue" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: NEW_BUTTON })).not.toBeInTheDocument();
  });
});
