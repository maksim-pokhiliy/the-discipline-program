import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { en } from "@app/lib/words/en";
import { render } from "@app/test/render";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));

import { LetterAgainView } from "./index";

const TOKEN = "synthetic-token-of-a-dead-link-0123456789-a";
const ENGLISH_PAGE = {
  language: { code: "en", tag: en.tag },
  languages: [],
  words: en.words,
};

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn<typeof fetch>(async () => new Response(null, { status: 410 })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a dead link that can bring no letter any more", () => {
  it("shows the page of an invite that is no longer valid, without the button", async () => {
    render(<LetterAgainView token={TOKEN} {...ENGLISH_PAGE} />);
    fireEvent.click(screen.getByRole("button", { name: "Send a new letter" }));

    expect(
      await screen.findByRole("heading", { level: 1, name: "Invite no longer valid" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Go to login" })).toHaveAttribute("href", "/login");
  });
});
