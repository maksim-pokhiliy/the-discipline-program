import { type User } from "@prisma/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UserRole } from "@repo/contracts/iam/auth";

import { watchAllLogged } from "../../test/all-logged";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import {
  changeUser,
  createAdminOf,
  createCoachOf,
  createWithoutPassword,
  inviteLinkTo,
  readUser,
  resetLinkTo,
  tokenInLetter,
} from "../../test/changed-address";
import {
  cleanupRaw,
  createTestLegacyIdentity,
  GOLDEN_BCRYPT_HASH,
  GOLDEN_PASSWORD,
} from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createHolder,
  LINK_LIFE_MS,
  listLinksOf,
  listLiveLinksOf,
  listLiveResetLinksOf,
  newEmail,
  useUpLetters,
} from "../../test/order-fixtures";
import { mail } from "../../test/scripted-mail";
import { resolveMobileShimIdentity } from "../mobile-compat/identity-resolver";
import { signMobileShimToken } from "../mobile-compat/shim-token";

import { iamAuthService } from "./auth-service";
import { iamInviteTokenApi } from "./invite-token";
import { iamPasswordResetApi } from "./password-reset";
import { iamUserAdminApi } from "./users-admin";

vi.mock("@repo/email", async (importOriginal) => {
  const { mailOver } = await import("../../test/scripted-mail");

  return mailOver(await importOriginal());
});
vi.mock("@repo/env/email", async () => (await import("../../test/scripted-mail")).mailEnv);

const NEW_PASSWORD = "a new password 27";
const GONE = { statusCode: 410 };
const MINUTE_MS = 60_000;

const ids = createBillingFixtureIds();

beforeEach(() => {
  watchAllLogged();
  mail.reset();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupOrderFixtures(ids);
});

const moveByAdmin = async (person: User): Promise<{ admin: User; to: string }> => {
  const [admin, to] = [await createAdminOf(ids), newEmail()];

  await changeUser(admin.id, person.id, { email: to });

  return { admin, to };
};

describe("an account with a password after its address is changed", () => {
  it("signs in by the new address with the same password, and not by the old one", async () => {
    const person = await createHolder(ids, { password: GOLDEN_BCRYPT_HASH });
    const { to } = await moveByAdmin(person);

    expect((await readUser(person.id)).password).toBe(GOLDEN_BCRYPT_HASH);
    expect(await iamAuthService.validateUser(person.email, GOLDEN_PASSWORD)).toBeNull();
    expect(await iamAuthService.validateUser(to, GOLDEN_PASSWORD)).toMatchObject({
      id: person.id,
      email: to,
    });
  });

  it("has no session of before and no confirmed address", async () => {
    const person = await createHolder(ids, { emailVerified: new Date(), tokenVersion: 4 });

    await moveByAdmin(person);

    expect(await iamAuthService.getUserById(person.id)).toMatchObject({ tokenVersion: 5 });
    expect((await readUser(person.id)).emailVerified).toBeNull();
  });

  it("has no app session of before", async () => {
    const person = await createHolder(ids);
    const { legacyUserId } = await createTestLegacyIdentity(person.id);
    const token = await signMobileShimToken({
      sub: person.id,
      legacyUserId,
      tokenVersion: person.tokenVersion,
    });

    expect(await resolveMobileShimIdentity(token)).toMatchObject({ kind: "authenticated" });

    await moveByAdmin(person);

    expect(await resolveMobileShimIdentity(token)).toEqual({ kind: "denied" });
  });

  it("has no link that opens it, and gets no new one", async () => {
    const person = await createHolder(ids);
    const oldLink = await inviteLinkTo(person.id, "live");

    await moveByAdmin(person);

    const links = await listLinksOf(person.id);

    expect(links.map(({ tokenHash }) => tokenHash)).toEqual([`moved:${links[0]?.id ?? ""}`]);
    await expect(iamInviteTokenApi.validate(oldLink)).rejects.toMatchObject(GONE);
  });
});

type LinkKind = Parameters<typeof inviteLinkTo>[1];

const OLD_LINKS: [name: string, kind: LinkKind, issuer: "admin" | "coach" | null][] = [
  ["a live one of a purchase", "live", null],
  ["a live one of a coach", "live", "coach"],
  ["a live one of an admin", "live", "admin"],
  ["a used one", "used", null],
  ["an expired one", "expired", null],
];

const issuerIdOf = async (issuer: "admin" | "coach" | null): Promise<string | null> => {
  if (issuer === null) {
    return null;
  }

  return issuer === "admin" ? (await createAdminOf(ids)).id : (await createCoachOf(ids)).user.id;
};

describe("a link of before a change of the address", () => {
  it.each(OLD_LINKS)("is unknown and opens nothing: %s", async (_name, kind, issuer) => {
    const person = await createWithoutPassword(ids);
    const oldLink = await inviteLinkTo(person.id, kind, await issuerIdOf(issuer));
    const [row] = await listLinksOf(person.id);

    await moveByAdmin(person);

    const kept = await cleanupRaw.userInviteToken.findUnique({ where: { id: row?.id ?? "" } });

    expect(kept?.tokenHash).toBe(`moved:${row?.id ?? ""}`);
    await expect(iamInviteTokenApi.validate(oldLink)).rejects.toMatchObject(GONE);
    await expect(
      iamInviteTokenApi.consume(oldLink, { password: NEW_PASSWORD }),
    ).rejects.toMatchObject(GONE);
    expect(await iamInviteTokenApi.canAskForLetter(oldLink)).toBe(false);
    expect((await readUser(person.id)).password).toBeNull();
  });

  it.each<[name: string, create: () => Promise<User>]>([
    ["with a password", () => createHolder(ids)],
    ["without a password", () => createWithoutPassword(ids)],
  ])("sets no new password when it is a reset link, for an account %s", async (_name, create) => {
    const person = await create();
    const reset = await resetLinkTo(person.id);

    await moveByAdmin(person);

    expect(await listLiveResetLinksOf(person.id)).toEqual([]);
    await expect(iamPasswordResetApi.validate(reset)).rejects.toMatchObject(GONE);
    await expect(
      iamPasswordResetApi.consume(reset, { password: NEW_PASSWORD }),
    ).rejects.toMatchObject(GONE);
    expect((await readUser(person.id)).password).toBe(person.password);
  });
});

describe("the new link of an account without a password", () => {
  it("is the only live one, is the admin's and lives as long as every invitation", async () => {
    const person = await createWithoutPassword(ids);

    await inviteLinkTo(person.id, "live");

    const { admin } = await moveByAdmin(person);
    const live = await listLiveLinksOf(person.id);

    expect(live).toMatchObject([{ createdByAdminId: admin.id }]);
    expect(Math.abs((live[0]?.expiresAt.getTime() ?? 0) - Date.now() - LINK_LIFE_MS)).toBeLessThan(
      MINUTE_MS,
    );
  });

  it("comes in the letter, sets the password and confirms the new address", async () => {
    const person = await createWithoutPassword(ids);
    const { to } = await moveByAdmin(person);
    const plainToken = tokenInLetter(mail.takeOne());

    expect(await iamInviteTokenApi.validate(plainToken)).toMatchObject({ email: to });
    expect(await iamInviteTokenApi.consume(plainToken, { password: NEW_PASSWORD })).toMatchObject({
      email: to,
    });
    expect((await readUser(person.id)).emailVerified).not.toBeNull();
    expect(await iamAuthService.validateUser(to, NEW_PASSWORD)).toMatchObject({ id: person.id });
  });

  it("is given after three letters in 24 hours, and two more are possible that day", async () => {
    const person = await createWithoutPassword(ids);

    await useUpLetters(person.id, new Date());

    const { admin } = await moveByAdmin(person);

    expect(await listLiveLinksOf(person.id)).toHaveLength(1);

    await iamUserAdminApi.resendInvite(admin.id, person.id);
    await iamUserAdminApi.resendInvite(admin.id, person.id);
    await expect(iamUserAdminApi.resendInvite(admin.id, person.id)).rejects.toMatchObject({
      statusCode: 429,
    });
    expect(await listLiveLinksOf(person.id)).toHaveLength(1);
  });

  it("is given to a coach without a password as well", async () => {
    const { user } = await createCoachOf(ids);
    const { admin } = await moveByAdmin(user);

    expect(await listLiveLinksOf(user.id)).toMatchObject([{ createdByAdminId: admin.id }]);
  });
});

describe("the old address after a change", () => {
  it("is free for a new user, who gets an account of his own", async () => {
    const person = await createHolder(ids);
    const { admin, to } = await moveByAdmin(person);
    const newcomer = await iamUserAdminApi.createUser(admin.id, {
      email: person.email,
      name: null,
      role: UserRole.ATHLETE,
      timezone: "UTC",
      coachIds: [],
    });

    ids.buyerIds.push(newcomer.id);

    expect(newcomer.id).not.toBe(person.id);
    expect(newcomer.email).toBe(person.email);
    expect(await readUser(person.id)).toMatchObject({ email: to });
  });
});
