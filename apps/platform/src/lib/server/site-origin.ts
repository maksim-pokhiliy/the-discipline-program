import { type RouteHandler } from "@repo/api-routes";

export const fromSite = (_handler: RouteHandler): RouteHandler => {
  throw new Error("fromSite is not implemented");
};

export const sitePreflight: RouteHandler = async () => {
  throw new Error("sitePreflight is not implemented");
};
