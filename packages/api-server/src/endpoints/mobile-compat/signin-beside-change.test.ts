import { afterEach, expect, it, vi } from "vitest";

import { GOLDEN_BCRYPT_HASH, GOLDEN_PASSWORD } from "../../test/golden-fixture";
import {
  cleanupRaw,
  createTestLegacyIdentity,
  createTestUser,
  mintTestLegacyUserId,
} from "../../test/helpers";
import { iamAuthService } from "../iam/auth-service";

import { resolveMobileShimIdentity } from "./identity-resolver";
import { createSigninApi } from "./signin";

const createdUserIds: string[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await cleanupRaw.mobileLegacyIdentity.deleteMany({ where: { userId: { in: createdUserIds } } });
  await cleanupRaw.user.deleteMany({ where: { id: { in: createdUserIds } } });
});

it("gives a token that is refused when the sessions ended behind the check of the password", async () => {
  const email = `shim-${crypto.randomUUID()}@test.local`;
  const { id } = await createTestUser({ email, password: GOLDEN_BCRYPT_HASH, tokenVersion: 3 });

  createdUserIds.push(id);
  await createTestLegacyIdentity(id, {
    legacyUserId: mintTestLegacyUserId(),
    legacyRoleId: 1,
    legacyPlanId: 1,
    legacyLevelId: 2,
    isEnabled: true,
  });

  const { validateUser } = iamAuthService;

  vi.spyOn(iamAuthService, "validateUser").mockImplementation(async (username, password) => {
    const validated = await validateUser(username, password);

    await cleanupRaw.user.update({ where: { id }, data: { tokenVersion: { increment: 1 } } });

    return validated;
  });

  const signedIn = await createSigninApi().signin({ username: email, password: GOLDEN_PASSWORD });

  if (signedIn.kind !== "ok") {
    throw new Error("The sign-in was denied");
  }

  expect(await resolveMobileShimIdentity(signedIn.payload.accessToken)).toEqual({
    kind: "denied",
  });
});
