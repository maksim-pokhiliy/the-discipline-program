import { NextResponse } from "next/server";

import { type RouteHandler } from "@repo/api-routes";
import { orderIdParamsSchema } from "@repo/contracts/billing/purchase";

const SEE_OTHER = 303;
const NO_CONTENT = 204;

const isPageLoad = ({ headers }: Request): boolean =>
  !headers.has("rsc") && !headers.get("sec-purpose")?.includes("prefetch");

export const GET: RouteHandler = async (request, context) => {
  if (!isPageLoad(request)) {
    return new Response(null, { status: NO_CONTENT });
  }

  const { orderId } = orderIdParamsSchema.parse(await context.params);
  const payPath = `/api/billing/orders/${encodeURIComponent(orderId)}/pay`;

  return NextResponse.redirect(new URL(payPath, request.url), SEE_OTHER);
};
