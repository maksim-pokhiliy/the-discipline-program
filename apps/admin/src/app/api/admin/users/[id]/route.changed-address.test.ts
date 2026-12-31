import { beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";
import { ConflictError, ForbiddenError } from "@repo/errors";

const { getServerSession, updateUser } = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  updateUser: vi.fn(),
}));

vi.mock("next-auth/next", () => ({ getServerSession }));
vi.mock("@app/lib/server/auth", async () => {
  const { createAuthWrappers } = await import("@repo/api-routes/auth");

  return createAuthWrappers({ providers: [] });
});
vi.mock("@repo/api-server/iam", () => ({ iamUserAdminApi: { updateUser, deleteUser: vi.fn() } }));
vi.mock("@repo/api-server/coaching", () => ({ coachingAdminUserViewApi: { getById: vi.fn() } }));
vi.mock("@repo/env/base", () => ({ baseEnv: {} }));

import { PUT } from "./route";

const USER_ID = "cjld2cjxh0000qzrmn831i7rn";
const ADMIN_ID = "cjld2cjxh0001qzrmn831i7rn";
const EMAIL = "anna@example.com";
const STAMP = new Date("2026-12-31T10:00:00.000Z");
const USER = {
  id: USER_ID,
  email: EMAIL,
  name: "Anna",
  role: UserRole.ATHLETE,
  image: null,
  timezone: "UTC",
  emailVerified: null,
  createdAt: STAMP,
  updatedAt: STAMP,
};

const signInAs = (role: UserRole | null): void => {
  getServerSession.mockResolvedValue(role === null ? null : { user: { id: ADMIN_ID, role } });
};

const put = (body: Record<string, unknown>): Promise<Response> =>
  PUT(
    new Request(`https://admin.example.com/api/admin/users/${USER_ID}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: USER_ID }) },
  );

beforeEach(() => {
  vi.clearAllMocks();
  signInAs(UserRole.ADMIN);
  updateUser.mockResolvedValue({ ...USER, letter: "SENT" });
});

describe("PUT /api/admin/users/[id] with an address", () => {
  it("hands the cleaned address on and gives back what became of the letter", async () => {
    const response = await put({ email: "  Anna@Example.COM " });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ id: USER_ID, email: EMAIL, letter: "SENT" });
    expect(updateUser).toHaveBeenCalledExactlyOnceWith(ADMIN_ID, USER_ID, { email: EMAIL });
  });

  it.each([
    ["malformed", "anna@", "Invalid email"],
    ["empty", "", "Invalid email"],
    [
      "of 321 characters",
      `${"a".repeat(309)}@example.com`,
      "String must contain at most 320 character(s)",
    ],
  ])(
    "is 400 with an issue at the field for an address that is %s",
    async (_name, email, message) => {
      const response = await put({ email });

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { issues: [{ path: "email", message }] },
      });
      expect(updateUser).not.toHaveBeenCalled();
    },
  );

  it.each<[name: string, role: UserRole | null, status: number]>([
    ["nobody", null, 401],
    ["a coach", UserRole.COACH, 403],
    ["an athlete", UserRole.ATHLETE, 403],
  ])("does not reach the users for %s", async (_name, role, status) => {
    signInAs(role);

    expect((await put({ email: EMAIL })).status).toBe(status);
    expect(updateUser).not.toHaveBeenCalled();
  });

  it("is 403 for a head coach by the word of the users", async () => {
    signInAs(UserRole.HEAD_COACH);
    updateUser.mockRejectedValue(new ForbiddenError("Admin role required"));

    const response = await put({ email: EMAIL });

    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({
      error: { message: "Admin role required" },
    });
  });

  it("names the field of a taken address", async () => {
    updateUser.mockRejectedValue(
      new ConflictError("User with this email already exists", { field: "email" }),
    );

    const response = await put({ email: EMAIL });

    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      error: {
        message: "User with this email already exists",
        details: { field: "email" },
      },
    });
  });
});
