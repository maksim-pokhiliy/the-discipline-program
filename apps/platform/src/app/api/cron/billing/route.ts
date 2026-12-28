import { NextResponse } from "next/server";

import { withPublicRoute } from "@repo/api-routes";

const NOT_IMPLEMENTED = 501;

export const maxDuration = 300;

const handler = async (): Promise<Response> => new NextResponse(null, { status: NOT_IMPLEMENTED });

export const GET = withPublicRoute(handler);
