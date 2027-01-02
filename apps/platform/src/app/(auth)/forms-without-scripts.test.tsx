import { beforeEach, describe, expect, it, vi } from "vitest";

import { resetSignInMocks } from "@app/test/sign-in-mocks";
import { firstHtmlOf } from "@app/test/sign-in-pages";

vi.mock("next/headers", async () => (await import("@app/test/sign-in-mocks")).nextHeaders);
vi.mock("next/navigation", async () => (await import("@app/test/sign-in-mocks")).nextNavigation);
vi.mock("@repo/api-server/iam", async () => (await import("@app/test/sign-in-mocks")).iamOfPages);

beforeEach(() => {
  resetSignInMocks();
});

describe("a form that is sent before the scripts have loaded", () => {
  it.each(["the sign-in", "the forgotten password", "the invitation", "the reset"] as const)(
    "puts nothing into the address: %s",
    async (view) => {
      const forms = Array.from((await firstHtmlOf(view)).querySelectorAll("form"));

      expect(forms.map(({ method }) => method)).toEqual(["post"]);
    },
  );
});
