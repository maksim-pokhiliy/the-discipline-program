import { type RouteHandler } from "@repo/api-routes";

const NOT_IMPLEMENTED = 501;

export const GET: RouteHandler = async () =>
  new Response("Not implemented", { status: NOT_IMPLEMENTED });
