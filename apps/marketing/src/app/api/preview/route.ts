import { NextResponse } from "next/server";

import { isPageLoad, type RouteHandler } from "@repo/api-routes";
import {
  LOCALE_PREVIEW_ENTRY_PURPOSE,
  LOCALE_PREVIEW_PROOF_PARAM,
} from "@repo/contracts/cms/locale";
import { marketingPagePath, PageSlug } from "@repo/contracts/cms/pages";
import { baseEnv } from "@repo/env/base";
import { logger } from "@repo/shared";

import { grantPreview, readPreviewProof } from "@app/lib/site/server";

const NO_CONTENT = 204;
const SEE_OTHER = 303;
const FORBIDDEN = 403;
const NO_STORE = { "Cache-Control": "no-store" };
const REFUSAL =
  "This preview link does not work. It is good for one minute: go back to Languages in the admin and press Preview again. If that does not help, the admin and the site do not share the same secret (docs/DEPLOY.md).";

const refuse = (proof: string): Response => {
  const hasSecret = !!baseEnv.REVALIDATE_SECRET;

  if (proof !== "" || !hasSecret) {
    logger.warn("marketing.preview.refused", { hasSecret });
  }

  return new Response(REFUSAL, {
    status: FORBIDDEN,
    headers: { ...NO_STORE, "Content-Type": "text/plain; charset=utf-8" },
  });
};

export const GET: RouteHandler = async (request) => {
  if (!isPageLoad(request)) {
    return new Response(null, { status: NO_CONTENT, headers: NO_STORE });
  }

  const proof = new URL(request.url).searchParams.get(LOCALE_PREVIEW_PROOF_PARAM) ?? "";
  const code = readPreviewProof(proof, LOCALE_PREVIEW_ENTRY_PURPOSE);

  if (code === null) {
    return refuse(proof);
  }

  const response = new NextResponse(null, {
    status: SEE_OTHER,
    headers: { ...NO_STORE, Location: marketingPagePath(PageSlug.HOME, code) },
  });

  grantPreview(response, code, request);
  logger.info("marketing.preview.opened", { locale: code });

  return response;
};
