import { describe, expect, it } from "vitest";

import { ConflictError, ForbiddenError, ValidationError } from "@repo/errors";

import { requestFieldErrorOf } from "./request-field-error";

const TAKEN = "This value is taken";

const emailErrorOf = (error: unknown): string | null => requestFieldErrorOf(error, "email", TAKEN);

describe("requestFieldErrorOf", () => {
  it("gives the caller's sentence for a conflict at the field", () => {
    expect(
      emailErrorOf(
        new ConflictError("User with this email already exists", { status: 409, field: "email" }),
      ),
    ).toBe(TAKEN);
  });

  it("gives the first issue at the field of a refused shape", () => {
    expect(
      emailErrorOf(
        new ValidationError("Validation failed", {
          issues: [
            { path: "name", message: "Too short" },
            { path: "email", message: "Invalid email" },
            { path: "email", message: "Too long" },
          ],
        }),
      ),
    ).toBe("Invalid email");
  });

  it("looks at the field it is asked about", () => {
    expect(
      requestFieldErrorOf(new ConflictError("Duplicate", { field: "slug" }), "slug", TAKEN),
    ).toBe(TAKEN);
  });

  it.each([
    { kind: "a conflict at another field", error: new ConflictError("Taken", { field: "name" }) },
    { kind: "a conflict without a field", error: new ConflictError("A HEAD_COACH already exists") },
    {
      kind: "an issue at another field",
      error: new ValidationError("Validation failed", {
        issues: [{ path: "name", message: "Too short" }],
      }),
    },
    { kind: "a refused shape without issues", error: new ValidationError("Validation failed") },
    {
      kind: "another refusal at the field",
      error: new ForbiddenError("Admin role required", { field: "email" }),
    },
    { kind: "a plain error", error: new Error("Failed to fetch") },
    { kind: "something that is no error", error: null },
  ])("gives null for $kind", ({ error }) => {
    expect(emailErrorOf(error)).toBeNull();
  });
});
