import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { prisma } from "../../db/client";
import { createBillingFixtureIds } from "../../test/billing-helpers";
import { cleanupRaw } from "../../test/helpers";
import {
  cleanupOrderFixtures,
  createAccount,
  createInvitingCoach,
  createLink,
  deleteAccount,
  LINK_LIFE_MS,
  listLinksOf,
  listLiveLinksOf,
  setPassword,
  useUpLetters,
} from "../../test/order-fixtures";
import { MS_PER_HOUR } from "../../test/purchase-stand";

import { iamInviteTokenApi } from "./invite-token";

const NOW = new Date("2026-03-10T10:00:00.000Z");
const DAY_MS = 24 * MS_PER_HOUR;
const PASSWORD = "valid-password-with-enough-length";

const ids = createBillingFixtureIds();
let coachId: string;

beforeAll(async () => {
  coachId = (await createInvitingCoach(ids)).id;
});

afterAll(async () => {
  await cleanupOrderFixtures(ids);
});

const hoursBefore = (now: Date, hours: number): Date =>
  new Date(now.getTime() - hours * MS_PER_HOUR);

const newToken = (): string => crypto.randomUUID().replaceAll("-", "").padEnd(43, "x");

describe("a link without an issuer", () => {
  it("is read and used as one of a coach", async () => {
    const account = await createAccount(ids);
    const issued = await iamInviteTokenApi.issue({ userId: account.id, createdByAdminId: null });

    expect(await iamInviteTokenApi.validate(issued.plainToken)).toMatchObject({
      email: account.email,
    });
    expect(await iamInviteTokenApi.consume(issued.plainToken, { password: PASSWORD })).toEqual({
      email: account.email,
      redirectTo: "/athlete",
    });
    await expect(iamInviteTokenApi.validate(issued.plainToken)).rejects.toMatchObject({
      statusCode: 410,
    });
  });

  it.each<[string, string, () => string | null, () => string | null]>([
    ["a coach", "a link without an issuer", () => coachId, () => null],
    ["nobody", "a coach's link", () => null, () => coachId],
    ["nobody", "another without an issuer", () => null, () => null],
  ])("issued by %s dies of %s", async (_earlier, _later, issuerOf, nextIssuerOf) => {
    const { id: userId } = await createAccount(ids);
    const earlier = await iamInviteTokenApi.issue({ userId, createdByAdminId: issuerOf() });
    const later = await iamInviteTokenApi.issue({ userId, createdByAdminId: nextIssuerOf() });

    await expect(iamInviteTokenApi.validate(earlier.plainToken)).rejects.toMatchObject({
      statusCode: 410,
    });
    await expect(iamInviteTokenApi.validate(later.plainToken)).resolves.toBeDefined();
    expect(await listLiveLinksOf(userId)).toHaveLength(1);
  });

  it("opens by the plain token its issuer gave", async () => {
    const account = await createAccount(ids);
    const plainToken = newToken();
    const issued = await iamInviteTokenApi.issue({
      userId: account.id,
      createdByAdminId: null,
      plainToken,
    });

    expect(issued.plainToken).toBe(plainToken);
    expect(await iamInviteTokenApi.validate(plainToken)).toMatchObject({ email: account.email });
  });

  it("lives 72 hours by the clock its issuer gave", async () => {
    const { id: userId } = await createAccount(ids);
    const issued = await iamInviteTokenApi.issue({ userId, createdByAdminId: null, now: NOW });

    expect(issued.expiresAt).toEqual(new Date(NOW.getTime() + LINK_LIFE_MS));
    expect(await listLinksOf(userId)).toMatchObject([
      { createdAt: NOW, expiresAt: issued.expiresAt, consumedAt: null, createdByAdminId: null },
    ]);
  });

  it("kills the earlier links at the hour its issuer gave", async () => {
    const { id: userId } = await createAccount(ids);
    const { link } = await createLink(userId, { createdAt: hoursBefore(NOW, 1) });

    await iamInviteTokenApi.issue({ userId, createdByAdminId: null, now: NOW });

    expect(await cleanupRaw.userInviteToken.findUnique({ where: { id: link.id } })).toEqual({
      ...link,
      consumedAt: NOW,
    });
  });
});

describe("issueWithinLimitInTx", () => {
  const issue = (userId: string, input: { now?: Date; plainToken?: string } = {}) =>
    prisma.$transaction((tx) =>
      iamInviteTokenApi.issueWithinLimitInTx(tx, { userId, createdByAdminId: null, ...input }),
    );

  let userId: string;

  beforeEach(async () => {
    userId = (await createAccount(ids)).id;
  });

  it("issues three links in 24 hours and refuses the fourth, the last one stays alive", async () => {
    const links = [];

    for (const hours of [3, 2, 1]) {
      links.push(await issue(userId, { now: hoursBefore(new Date(), hours) }));
    }

    const before = await listLinksOf(userId);

    await expect(issue(userId)).rejects.toMatchObject({
      statusCode: 429,
      message: "Too many resends in 24 hours",
    });
    expect(await listLinksOf(userId)).toEqual(before);
    await expect(iamInviteTokenApi.validate(links.at(-1)?.plainToken ?? "")).resolves.toBeDefined();
  });

  it("counts by the hour it is given: a row a second older than 24 hours is out, one a second younger is in", async () => {
    await createLink(userId, { createdAt: new Date(NOW.getTime() - DAY_MS - 1_000) });
    await createLink(userId, { createdAt: hoursBefore(NOW, 2) });
    await createLink(userId, { createdAt: hoursBefore(NOW, 1) });

    await expect(issue(userId, { now: NOW })).resolves.toMatchObject({
      expiresAt: new Date(NOW.getTime() + LINK_LIFE_MS),
    });

    const { id: another } = await createAccount(ids);

    await createLink(another, { createdAt: new Date(NOW.getTime() - DAY_MS + 1_000) });
    await createLink(another, { createdAt: hoursBefore(NOW, 2) });
    await createLink(another, { createdAt: hoursBefore(NOW, 1) });

    await expect(issue(another, { now: NOW })).rejects.toMatchObject({ statusCode: 429 });
  });

  it("counts the links of a person with those without an issuer, dead ones too", async () => {
    await createLink(userId, {
      createdAt: hoursBefore(NOW, 3),
      createdByAdminId: coachId,
      consumedAt: hoursBefore(NOW, 2),
    });
    await createLink(userId, { createdAt: hoursBefore(NOW, 2), consumedAt: hoursBefore(NOW, 1) });
    await createLink(userId, { createdAt: hoursBefore(NOW, 1), createdByAdminId: coachId });

    await expect(issue(userId, { now: NOW })).rejects.toMatchObject({ statusCode: 429 });
    expect(await listLinksOf(userId)).toHaveLength(3);
  });

  it("counts each account for itself", async () => {
    const { id: neighbour } = await createAccount(ids);

    await useUpLetters(neighbour, NOW);

    await expect(issue(userId, { now: NOW })).resolves.toBeDefined();
    expect(await listLiveLinksOf(userId)).toHaveLength(1);
  });

  it("gives the last place to one of two at once", async () => {
    const now = new Date();

    await createLink(userId, { createdAt: hoursBefore(now, 2) });
    await createLink(userId, { createdAt: hoursBefore(now, 1) });

    const outcomes = await Promise.allSettled([issue(userId), issue(userId)]);

    expect(outcomes.map(({ status }) => status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(outcomes.find(({ status }) => status === "rejected")).toMatchObject({
      reason: { statusCode: 429 },
    });
    expect(await listLinksOf(userId)).toHaveLength(3);
    expect(await listLiveLinksOf(userId)).toHaveLength(1);
  });
});

describe("canAskForLetter", () => {
  const dayAgo = (): Date => new Date(Date.now() - DAY_MS);
  const longAgo = (): Date => new Date(Date.now() - 4 * DAY_MS);

  it.each([
    ["expired", { createdAt: longAgo }],
    ["replaced and not yet expired", { createdAt: dayAgo, consumedAt: dayAgo }],
    ["replaced and expired", { createdAt: longAgo, consumedAt: dayAgo }],
  ] as const)("is true for a link of a paying account that is %s", async (_name, dates) => {
    const { id: userId } = await createAccount(ids);
    const { plainToken } = await createLink(userId, {
      createdAt: dates.createdAt(),
      consumedAt: "consumedAt" in dates ? dates.consumedAt() : null,
    });

    expect(await iamInviteTokenApi.canAskForLetter(plainToken)).toBe(true);
  });

  it("is true for a coach's link that a payment has replaced", async () => {
    const { id: userId } = await createAccount(ids);
    const { plainToken } = await createLink(userId, {
      createdAt: dayAgo(),
      createdByAdminId: coachId,
      consumedAt: new Date(),
    });

    await createLink(userId, { createdAt: new Date() });

    expect(await iamInviteTokenApi.canAskForLetter(plainToken)).toBe(true);
  });

  it("is false for a token nobody was given", async () => {
    expect(await iamInviteTokenApi.canAskForLetter(newToken())).toBe(false);
  });

  it("is false for a live link", async () => {
    const { id: userId } = await createAccount(ids);
    const { plainToken } = await createLink(userId, { createdAt: new Date() });

    expect(await iamInviteTokenApi.canAskForLetter(plainToken)).toBe(false);
  });

  it("is false once the account has a password", async () => {
    const { id: userId } = await createAccount(ids);
    const { plainToken } = await createLink(userId, { createdAt: longAgo() });

    await setPassword(userId);

    expect(await iamInviteTokenApi.canAskForLetter(plainToken)).toBe(false);
  });

  it("is false for a deleted account", async () => {
    const account = await createAccount(ids);
    const { plainToken } = await createLink(account.id, { createdAt: longAgo() });

    await deleteAccount(account, new Date());

    expect(await iamInviteTokenApi.canAskForLetter(plainToken)).toBe(false);
  });

  it("is false for an account that only a person ever invited", async () => {
    const { id: userId } = await createAccount(ids);
    const { plainToken } = await createLink(userId, {
      createdAt: longAgo(),
      createdByAdminId: coachId,
    });

    await createLink(userId, { createdAt: dayAgo(), createdByAdminId: coachId });

    expect(await iamInviteTokenApi.canAskForLetter(plainToken)).toBe(false);
  });
});
