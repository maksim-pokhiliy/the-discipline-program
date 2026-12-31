import { describe, expect, it } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";

import { validateCallbackUrl } from "./validate-callback-url";

const LONG_QUERY = `?note=${"x".repeat(2_000)}`;

describe("the way back of a sign-in", () => {
  it.each([
    "/",
    "/?from=letter",
    "/athlete",
    "/athlete/",
    "/athlete/checkout/order-1",
    "/athlete/records?tab=lifts&tab=runs#top",
    `/athlete/profile${LONG_QUERY}`,
    "/athlete/profile/../records",
    "/athlete/a%20b?next=//elsewhere.example/../x",
    "/coach/plans/plan-1",
    "/login?lang=uk",
  ])("is kept as it was written: %s", (address) => {
    expect(validateCallbackUrl(address)).toBe(address);
  });

  it.each([
    ["dots", "/athlete/..//elsewhere.example"],
    ["dots and a long query", `/athlete/..//elsewhere.example${LONG_QUERY}`],
    ["encoded dots", "/athlete/%2e%2e//elsewhere.example"],
    ["half encoded dots", "/athlete/.%2E//elsewhere.example"],
    ["dots and backslashes", "/athlete\\..\\\\elsewhere.example"],
    ["dots and one backslash", "/athlete/../\\elsewhere.example"],
    ["a tab inside the dots", "/athlete/.\t.//elsewhere.example"],
    ["a line break inside the dots", "/athlete/.\n./\r/elsewhere.example"],
    ["two slashes", "//elsewhere.example/athlete"],
    ["a slash and a backslash", "/\\elsewhere.example/athlete"],
    ["a tab between two slashes", "/\t/elsewhere.example/athlete"],
    ["two slashes and nothing behind them", "/\t/"],
    ["a whole address", "https://elsewhere.example/athlete"],
  ])("never leads to another site: %s", (_name, address) => {
    expect(validateCallbackUrl(address)).toBeNull();
  });

  describe.each(["own-site.invalid", "same-site.invalid"])(
    "does not take a named host for ours: %s",
    (host) => {
      it.each([
        ["two slashes", `//${host}`],
        ["a slash and a backslash", `/\\${host}`],
        ["a port", `//${host}:443`],
        ["a user", `//u:p@${host}`],
        ["capitals", `//${host.toUpperCase()}`],
        ["a tab between the slashes", `/\t/${host}`],
      ])("%s", (_name, site) => {
        const platformRoles = [UserRole.ATHLETE, UserRole.COACH, UserRole.HEAD_COACH];
        const adminRoles = [UserRole.ADMIN, UserRole.HEAD_COACH];

        expect(
          [
            validateCallbackUrl(`${site}/athlete`, { allowedRoles: platformRoles }),
            validateCallbackUrl(`${site}/login`, { allowedRoles: adminRoles }),
            validateCallbackUrl(`${site}/`, { allowedRoles: adminRoles }),
            validateCallbackUrl(site),
          ].filter((address) => address !== null),
        ).toEqual([]);
      });
    },
  );

  it.each([
    "/athlete/../api/auth/signout",
    "/athlete/%2e%2e/api/auth/signout",
    "/athlete/records/../../forgot-password",
    "/api/auth/signout",
    "/athletes",
  ])("stays under the pages it may lead to: %s", (address) => {
    expect(validateCallbackUrl(address)).toBeNull();
  });

  it("compares with the pages of the allowed roles", () => {
    const allowedRoles = [UserRole.ATHLETE];

    expect(validateCallbackUrl("/athlete/records", { allowedRoles })).toBe("/athlete/records");
    expect(validateCallbackUrl("/coach/plans", { allowedRoles })).toBeNull();
    expect(validateCallbackUrl("/athlete/../coach/plans", { allowedRoles })).toBeNull();
  });

  it.each([null, undefined, "", "athlete"])("is nothing without a path: %s", (address) => {
    expect(validateCallbackUrl(address)).toBeNull();
  });
});
