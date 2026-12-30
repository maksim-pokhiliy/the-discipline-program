import { withPublicRoute } from "@repo/api-routes";
import { createMobileBearerAuth, type LegacyShimHandler } from "@repo/api-routes/legacy-shim";
import type { RouteHandler } from "@repo/api-routes/types";

import { mobileCompatRoutes, resolveMobileShimIdentity } from "../endpoints/mobile-compat";
import { signMobileShimToken } from "../endpoints/mobile-compat/shim-token";

import type { ProgramAthlete } from "./mobile-program-fixtures";

export const REQUEST_ID = "mobile-shim-stand-request";

const BASE_URL = "http://localhost/api/v1";

export type ShimAnswer = { status: number; headers: [string, string][]; body: string };

const withBearer = createMobileBearerAuth(resolveMobileShimIdentity);

export const mountPublic = (handler: RouteHandler): RouteHandler => withPublicRoute(handler);

export const mountWithBearer = (handler: LegacyShimHandler): RouteHandler =>
  withPublicRoute(withBearer(handler));

const programRoute = mountWithBearer(mobileCompatRoutes.getProgram);

export const tokenOf = ({ userId, tokenVersion, identity }: ProgramAthlete): Promise<string> =>
  signMobileShimToken({ sub: userId, legacyUserId: identity.legacyUserId, tokenVersion });

type ShimCall = {
  path: string;
  method?: string;
  token?: string | null;
  json?: unknown;
  params?: Record<string, string>;
};

export const callShim = async (
  route: RouteHandler,
  { path, method = "GET", token = null, json, params = {} }: ShimCall,
): Promise<ShimAnswer> => {
  const headers = new Headers({ "x-request-id": REQUEST_ID });

  if (token !== null) {
    headers.set("authorization", `Bearer ${token}`);
  }

  if (json !== undefined) {
    headers.set("content-type", "application/json");
  }

  const response = await route(
    new Request(`${BASE_URL}${path}`, {
      method,
      headers,
      ...(json !== undefined && { body: JSON.stringify(json) }),
    }),
    { params: Promise.resolve(params) },
  );

  return {
    status: response.status,
    headers: [...response.headers.entries()],
    body: await response.text(),
  };
};

export const requestProgramByQuery = async (
  athlete: ProgramAthlete,
  query: Record<string, string>,
): Promise<ShimAnswer> =>
  callShim(programRoute, {
    path: `/program?${new URLSearchParams(query).toString()}`,
    token: await tokenOf(athlete),
  });

export const requestProgram = (athlete: ProgramAthlete, date: string): Promise<ShimAnswer> =>
  requestProgramByQuery(athlete, {
    userId: String(athlete.identity.legacyUserId),
    scheduledDate: date,
  });

export const requestProgramWithoutToken = (
  athlete: ProgramAthlete,
  date: string,
): Promise<ShimAnswer> =>
  callShim(programRoute, {
    path: `/program?userId=${athlete.identity.legacyUserId}&scheduledDate=${date}`,
  });

const jsonAnswer = (status: number, body: string): ShimAnswer => ({
  status,
  headers: [
    ["content-type", "application/json"],
    ["x-request-id", REQUEST_ID],
  ],
  body,
});

const emptyAnswer = (status: number): ShimAnswer => ({
  status,
  headers: [["x-request-id", REQUEST_ID]],
  body: "",
});

export const okAnswer = (body: string): ShimAnswer => jsonAnswer(200, body);

export const NO_PROGRAM_ANSWER = emptyAnswer(404);

export const DENIED_ANSWER = emptyAnswer(403);

export const errorAnswer = (message: string): ShimAnswer =>
  jsonAnswer(500, `{"error":{"code":"INTERNAL_SERVER_ERROR","message":"${message}"}}`);

export const CORRUPT_ANSWER = errorAnswer("Published day snapshot has a corrupt dailyProgram");

export const kindTail = ({ kind, identity }: ProgramAthlete): string =>
  kind === "GENERAL"
    ? `"trainingLevel":{"id":2,"name":"Pro"}}`
    : `"userId":${identity.legacyUserId}}`;

export const trainingBody = (
  athlete: ProgramAthlete,
  id: number,
  date: string,
  exercise: string,
): string =>
  `{"id":${id},"scheduledDate":"${date}","isRestDay":false,"dailyProgram":{"dayTrainings":[{"trainingNumber":1,"blocks":[{"name":"WOD","exercises":["${exercise}"]}]}]},${kindTail(athlete)}`;

export const restBody = (athlete: ProgramAthlete, id: number, date: string): string =>
  `{"id":${id},"scheduledDate":"${date}","isRestDay":true,"dailyProgram":null,${kindTail(athlete)}`;

export const textBody = (athlete: ProgramAthlete, date: string): string =>
  `{"id":0,"scheduledDate":"${date}","isRestDay":false,"dailyProgram":{"dayTrainings":[{"trainingNumber":1,"blocks":[{"name":"Subscription inactive","exercises":["Program access is paused."]}]}]},${kindTail(athlete)}`;
