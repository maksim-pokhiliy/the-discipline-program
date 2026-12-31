import { beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";

const { getServerSession, resendInvite } = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resendInvite: vi.fn(),
}));

vi.mock("next-auth/next", () => ({ getServerSession }));
vi.mock("@app/lib/server/auth", async () => {
  const { createAuthWrappers } = await import("@repo/api-routes/auth");

  return createAuthWrappers({ providers: [] });
});
vi.mock("@repo/api-server/iam", () => ({ iamUserAdminApi: { resendInvite } }));
vi.mock("@repo/env/base", () => ({ baseEnv: {} }));

import { POST } from "./route";

const USER_ID = "cjld2cjxh0000qzrmn831i7rn";
const ADMIN_ID = "cjld2cjxh0001qzrmn831i7rn";
const EXPIRES_AT = "2027-01-03T10:00:00.000Z";

const post = (): Promise<Response> =>
  POST(
    new Request(`https://admin.example.com/api/admin/users/${USER_ID}/invite/resend`, {
      method: "POST",
    }),
    { params: Promise.resolve({ id: USER_ID }) },
  );

beforeEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/admin/users/[id]/invite/resend", () => {
  it.each(["SENT", "NOT_CONFIRMED"])("gives back what became of the letter: %s", async (letter) => {
    getServerSession.mockResolvedValue({ user: { id: ADMIN_ID, role: UserRole.ADMIN } });
    resendInvite.mockResolvedValue({ expiresAt: new Date(EXPIRES_AT), letter });

    const response = await post();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ expiresAt: EXPIRES_AT, letter });
    expect(resendInvite).toHaveBeenCalledExactlyOnceWith(ADMIN_ID, USER_ID);
  });
});
