import { after } from "next/server";

import { createPatchByParamHandler, RATE_LIMIT_TIER, withAuthRateLimit } from "@repo/api-routes";
import {
  type MarketingRevalidationTarget,
  marketingRevalidationTarget,
  pageSlugRouteParamsSchema,
  updatePageSectionBodySchema,
} from "@repo/contracts/cms/pages";
import { baseEnv } from "@repo/env/base";
import { logger } from "@repo/shared";

import { withAdminAuth } from "@app/lib/server/auth";
import { cmsPagesAdminApi } from "@app/lib/server/cms-pages-admin-api";

const REVALIDATE_TIMEOUT_MS = 10_000;
const REVALIDATE_ERROR_BODY_PREVIEW_LENGTH = 200;

async function triggerMarketingRevalidation(target: MarketingRevalidationTarget): Promise<void> {
  const secret = baseEnv.REVALIDATE_SECRET;

  if (!secret) {
    logger.warn("marketing revalidation skipped: REVALIDATE_SECRET not set", { ...target });

    return;
  }

  const query = new URLSearchParams({
    path: target.path,
    ...(target.type !== undefined && { type: target.type }),
  });
  const url = `${baseEnv.NEXT_PUBLIC_MARKETING_URL}/api/revalidate?${query.toString()}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REVALIDATE_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      cache: "no-store",
      headers: { Authorization: `Bearer ${secret}` },
      signal: controller.signal,
    });

    if (!response.ok) {
      const body = await response.text().catch(() => "");

      logger.error("marketing revalidation returned non-2xx", {
        ...target,
        status: response.status,
        body: body.slice(0, REVALIDATE_ERROR_BODY_PREVIEW_LENGTH),
      });
    }
  } catch (err) {
    logger.error("failed to revalidate marketing page", {
      ...target,
      error: err instanceof Error ? err.name : "unknown",
    });
  } finally {
    clearTimeout(timeout);
  }
}

export const PATCH = withAdminAuth(
  withAuthRateLimit(
    createPatchByParamHandler(
      async ({ slug }, body) => {
        await cmsPagesAdminApi.updateSection({ ...body, pageSlug: slug });
        after(() => triggerMarketingRevalidation(marketingRevalidationTarget(slug, body.locale)));
      },
      pageSlugRouteParamsSchema,
      updatePageSectionBodySchema,
    ),
    RATE_LIMIT_TIER.API,
  ),
);
