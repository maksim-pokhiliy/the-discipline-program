import { type RouteHandler } from "@repo/api-routes";

const NOT_IMPLEMENTED = 501;

export const POST: RouteHandler = async () =>
  new Response("Not implemented", { status: NOT_IMPLEMENTED });
