import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";

import { cleanupBillingFixtures, createBillingFixtureIds } from "../../test/billing-helpers";
import { GOLDEN_BCRYPT_HASH, GOLDEN_PASSWORD } from "../../test/golden-fixture";
import {
  type AthleteKind,
  closedSubscription,
  createLinkedPlan,
  createProgramAthlete,
  enroll,
  openSubscription,
  type ProgramAthlete,
  type SubscriptionForm,
} from "../../test/mobile-program-fixtures";
import {
  callShim,
  mountPublic,
  mountWithBearer,
  okAnswer,
  type ShimAnswer,
  tokenOf,
} from "../../test/mobile-shim-stand";

import { mobileCompatRoutes } from "./index";

const ids = createBillingFixtureIds();

const NEW_PASSWORD = "NewPassw0rd!23";
const PROFILE = {
  firstName: "Ada",
  lastName: "Stone",
  phoneNumber: "+15550000000",
  dateOfBirth: "1990-05-01",
};

const SUBSCRIPTIONS: [name: string, build: (now: Date) => SubscriptionForm][] = [
  ["an open", openSubscription],
  ["a closed", closedSubscription],
];

const signedIn = z.object({ accessToken: z.string().min(1) }).passthrough();

const createSubscribedAthlete = async (
  kind: AthleteKind,
  subscription: SubscriptionForm,
): Promise<ProgramAthlete> => {
  const athlete = await createProgramAthlete(ids, kind, { password: GOLDEN_BCRYPT_HASH });

  await enroll(ids, await createLinkedPlan(ids, athlete), athlete, { subscription });

  return athlete;
};

const signIn = (athlete: ProgramAthlete, password: string): Promise<ShimAnswer> =>
  callShim(mountPublic(mobileCompatRoutes.signin), {
    path: "/auth/signin",
    method: "POST",
    json: { username: athlete.email, password },
  });

const userDto = ({ email, identity }: ProgramAthlete, profile: Partial<typeof PROFILE> = {}) => ({
  id: identity.legacyUserId,
  isEnabled: true,
  username: email,
  userRole: { id: 1, name: "USER" },
  userPlan: { id: 1, name: "General" },
  trainingLevel: { id: 2, name: "Pro" },
  firstName: null,
  lastName: null,
  phoneNumber: null,
  dateOfBirth: null,
  team: null,
  ...profile,
});

afterEach(async () => {
  await cleanupBillingFixtures(ids);
});

describe.each(SUBSCRIPTIONS)("the account of an athlete with %s subscription", (_name, build) => {
  it("signs in and gets a token", async () => {
    const athlete = await createSubscribedAthlete("GENERAL", build(new Date()));
    const { status, body } = await signIn(athlete, GOLDEN_PASSWORD);
    const { accessToken, ...payload } = signedIn.parse(JSON.parse(body));

    expect({ status, payload }).toEqual({
      status: 200,
      payload: {
        userId: athlete.identity.legacyUserId,
        userRole: { id: 1, name: "USER" },
        userPlan: { id: 1, name: "General" },
      },
    });
    expect(
      await callShim(mountWithBearer(mobileCompatRoutes.getUser), {
        path: `/user/${athlete.identity.legacyUserId}`,
        token: accessToken,
        params: { id: String(athlete.identity.legacyUserId) },
      }),
    ).toEqual(okAnswer(JSON.stringify(userDto(athlete))));
  });

  it("updates the profile", async () => {
    const athlete = await createSubscribedAthlete("GENERAL", build(new Date()));

    expect(
      await callShim(mountWithBearer(mobileCompatRoutes.updateUser), {
        path: "/user",
        method: "PUT",
        token: await tokenOf(athlete),
        json: { id: athlete.identity.legacyUserId, ...PROFILE },
      }),
    ).toEqual(okAnswer(JSON.stringify(userDto(athlete, PROFILE))));
  });

  it("changes the password and signs in with the new one", async () => {
    const athlete = await createSubscribedAthlete("GENERAL", build(new Date()));
    const { status, body } = await callShim(mountWithBearer(mobileCompatRoutes.changePassword), {
      path: "/user/changePassword",
      method: "PATCH",
      token: await tokenOf(athlete),
      json: {
        userId: athlete.identity.legacyUserId,
        oldPassword: GOLDEN_PASSWORD,
        newPassword: NEW_PASSWORD,
      },
    });

    expect({ status, body }).toEqual({ status: 200, body: "" });
    expect((await signIn(athlete, NEW_PASSWORD)).status).toBe(200);
  });
});

describe("the catalogs", () => {
  it("are the whole lists for a request without a token", async () => {
    expect(
      await callShim(mountPublic(mobileCompatRoutes.trainingLevels), {
        path: "/trainingLevel/all",
      }),
    ).toEqual(
      okAnswer(
        '[{"id":1,"name":"Scaled"},{"id":2,"name":"Pro"},{"id":3,"name":"Advanced"},{"id":4,"name":"Functional Bodybuilding"}]',
      ),
    );
    expect(
      await callShim(mountPublic(mobileCompatRoutes.userPlans), { path: "/userPlans" }),
    ).toEqual(okAnswer('[{"id":1,"name":"General"},{"id":2,"name":"Individual"}]'));
  });
});
