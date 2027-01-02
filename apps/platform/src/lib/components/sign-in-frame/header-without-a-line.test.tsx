import { screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { render } from "@app/test/render";

import { SignInFrame } from "./index";

vi.mock("next/navigation", async () => (await import("@app/test/sign-in-mocks")).nextNavigation);

it("draws nothing in the place of a line that is not there", () => {
  render(
    <SignInFrame
      language={{ code: "en", tag: "en-GB" }}
      words={{
        title: "The Discipline Program",
        description: "Coach & Athlete training platform",
        notifications: "Notifications",
        changeLanguage: "Change language",
      }}
      languages={[]}
      title="Forgot your password?"
      text="Check your inbox."
    >
      <button type="button">Back to login</button>
    </SignInFrame>,
  );

  const heading = screen.getByRole("heading", { level: 1 });
  const texts = Array.from(
    heading.parentElement?.querySelectorAll("h1, h2, h3, h4, h5, h6, p") ?? [],
  );

  expect(texts.map((text) => text.textContent)).toEqual([
    "Forgot your password?",
    "Check your inbox.",
  ]);
});
