import { type AdminUserView } from "@repo/contracts/coaching/admin-user-view";
import { HealthStatus } from "@repo/contracts/coaching/athlete-profile";
import { UserRole } from "@repo/contracts/iam/auth";
import { type CoachListItem, type UpdateUserResponse } from "@repo/contracts/iam/user";

const FIXTURE_DATE = new Date("2026-12-15T12:00:00.000Z");

export const USER_ID = "clz00000000000000000usr1";
export const USER_ROUTE = `/api/admin/users/${USER_ID}`;
export const PRESENT_ADDRESS = "aria@example.com";
export const NEW_ADDRESS = "aria.stone@example.com";

export const ASSIGNED_COACH: CoachListItem = {
  id: "clz00000000000000000cch1",
  userId: "clz00000000000000000usr2",
  name: "Marek Lind",
  email: "marek@example.com",
};

export const makeUserView = (overrides: Partial<AdminUserView> = {}): AdminUserView => ({
  id: USER_ID,
  email: PRESENT_ADDRESS,
  name: "Aria Stone",
  role: UserRole.COACH,
  image: null,
  timezone: "Europe/Warsaw",
  emailVerified: null,
  createdAt: FIXTURE_DATE,
  updatedAt: FIXTURE_DATE,
  hasPassword: true,
  athleteProfile: null,
  coachProfile: null,
  ...overrides,
});

export const makeAthleteView = (overrides: Partial<AdminUserView> = {}): AdminUserView =>
  makeUserView({
    role: UserRole.ATHLETE,
    athleteProfile: {
      id: "clz00000000000000000ath1",
      userId: USER_ID,
      image: null,
      gender: null,
      heightCm: null,
      weightKg: null,
      healthStatus: HealthStatus.HEALTHY,
      healthNote: null,
      profileSelections: null,
      createdAt: FIXTURE_DATE,
      updatedAt: FIXTURE_DATE,
      assignedCoaches: [ASSIGNED_COACH],
    },
    ...overrides,
  });

export const makeUpdateAnswer = (
  letter: UpdateUserResponse["letter"],
  overrides: Partial<UpdateUserResponse> = {},
): UpdateUserResponse => ({
  id: USER_ID,
  email: NEW_ADDRESS,
  name: "Aria Stone",
  role: UserRole.COACH,
  image: null,
  timezone: "Europe/Warsaw",
  emailVerified: null,
  createdAt: FIXTURE_DATE,
  updatedAt: FIXTURE_DATE,
  ...overrides,
  letter,
});
