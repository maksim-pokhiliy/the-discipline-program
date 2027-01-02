import { inspect } from "node:util";

import { vi } from "vitest";

import { type MonitoringPort, type RouteHandler, setMonitoring } from "@repo/api-routes";

import { postRequest, routeContext } from "@app/test/athlete-route";

export const SITE = "https://site.example.test";
export const PLATFORM = "https://platform.example.test";
export const OTHER_SITE = "https://another.example.test";

export const ORDERS_PATH = "/api/billing/orders";
export const SECRET = "synthetic-secret-of-an-order-0123456789-abc";
export const EMAIL = "marker.anna@orders.test";
export const NAME = "Zoreslava Marker";

export const PROGRAM = {
  productId: "clz00000000000000000prd1",
  slug: "strength-base",
  title: "Strength Base",
};

export const START_BODY = {
  priceId: "clz00000000000000000prc1",
  autoRenew: true,
  name: NAME,
  email: EMAIL,
  locale: "uk",
};

export type Outcome = Record<string, unknown>;

export const postFrom = (
  route: RouteHandler,
  path: string,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
): Promise<Response> =>
  Promise.resolve(route(postRequest(path, body, { origin: SITE, ...headers }), routeContext()));

export const optionsFrom = (route: RouteHandler, path: string, origin: string): Promise<Response> =>
  Promise.resolve(
    route(
      new Request(`${PLATFORM}${path}`, {
        method: "OPTIONS",
        headers: { origin, "access-control-request-method": "POST" },
      }),
      routeContext(),
    ),
  );

export const whereItLeads = (response: Response): URL =>
  new URL(response.headers.get("location") ?? "about:blank", PLATFORM);

export const watchLogAndReports = (): (() => string) => {
  const reports: unknown[] = [];
  const port: MonitoringPort = {
    captureException: (...report) => {
      reports.push(report);

      return "synthetic-report";
    },
    captureMessage: (...report) => {
      reports.push(report);

      return "synthetic-report";
    },
    setUser: (user) => void reports.push(user),
    setContext: (...context) => void reports.push(context),
    flush: async () => true,
  };
  const spies = (["debug", "info", "log", "warn", "error"] as const).map((method) =>
    vi.spyOn(console, method).mockImplementation(() => undefined),
  );

  setMonitoring(port);

  return () => inspect([spies.flatMap(({ mock }) => mock.calls), reports], { depth: 12 });
};
