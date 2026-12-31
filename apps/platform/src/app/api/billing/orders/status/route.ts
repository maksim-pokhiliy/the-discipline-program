import { type RouteHandler } from "@repo/api-routes";

export const maxDuration = 300;

export const POST: RouteHandler = async () => new Response("Not implemented", { status: 501 });

export const OPTIONS: RouteHandler = async () => new Response("Not implemented", { status: 501 });
