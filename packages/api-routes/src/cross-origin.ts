import { type RouteHandler } from "./types";

export type CrossOrigin = {
  guard: (handler: RouteHandler) => RouteHandler;
  preflight: RouteHandler;
};

export const createCrossOrigin = (_site: { origin: string }): CrossOrigin => {
  throw new Error("createCrossOrigin is not implemented");
};
