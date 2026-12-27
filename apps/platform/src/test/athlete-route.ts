import {
  type CachedResponse,
  type IdempotencyStorePort,
  type RateLimiterPort,
  setIdempotencyStore,
  setRateLimiter,
} from "@repo/api-routes";
import { UserRole } from "@repo/contracts/iam/auth";

export const ATHLETE_ID = "clz00000000000000000usr1";

const ORIGIN = "https://platform.example.test";

export type TestSession = { user: { id: string; role: UserRole } } | null;

export const sessionOf = (role: UserRole): TestSession => ({ user: { id: ATHLETE_ID, role } });

export const ATHLETE_SESSION = sessionOf(UserRole.ATHLETE);
export const ADMIN_SESSION = sessionOf(UserRole.ADMIN);

type LimiterCheck = { key: string; limit: number; windowMs: number };

export const installRateLimiter = (): LimiterCheck[] => {
  const checks: LimiterCheck[] = [];
  const limiter: RateLimiterPort = {
    check: async (key, limit, windowMs) => {
      checks.push({ key, limit, windowMs });

      return { allowed: true, limit, remaining: limit - 1, resetAt: Date.now() + windowMs };
    },
  };

  setRateLimiter(limiter);

  return checks;
};

export const installIdempotencyStore = (): void => {
  const stored = new Map<string, { requestFingerprint: string; response: CachedResponse }>();
  const store: IdempotencyStorePort = {
    lookup: async ({ key, scope, route, requestFingerprint }) => {
      const found = stored.get([key, scope, route].join(" "));

      if (found === undefined) {
        return { kind: "miss" };
      }

      return found.requestFingerprint === requestFingerprint
        ? { kind: "replay", cached: found.response }
        : { kind: "mismatch" };
    },
    persist: async ({ key, scope, route, requestFingerprint, response }) => {
      stored.set([key, scope, route].join(" "), { requestFingerprint, response });

      return { status: "persisted" };
    },
  };

  setIdempotencyStore(store);
};

export const routeContext = (
  params: Record<string, string> = {},
): { params: Promise<Record<string, string>> } => ({ params: Promise.resolve(params) });

export const getRequest = (path: string): Request => new Request(`${ORIGIN}${path}`);

export const postRequest = (
  path: string,
  body?: Record<string, unknown>,
  headers: Record<string, string> = {},
): Request =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
