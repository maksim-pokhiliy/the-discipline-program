import { NextResponse } from "next/server";

const SEE_OTHER = 303;

export const seeOther = (location: string): NextResponse =>
  new NextResponse(null, {
    status: SEE_OTHER,
    headers: { "Cache-Control": "no-store", Location: location },
  });
