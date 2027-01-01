import {
  type Price as PrismaPrice,
  type Product as PrismaProduct,
  type ProductTranslation,
  type Prisma,
} from "@prisma/client";
import { z } from "zod";

import { DEFAULT_LOCALE_CODE } from "@repo/contracts/cms/locale";
import {
  type AdminProduct,
  type Price,
  type ProductFeature,
  productFeatureSchema,
  type ServedProduct,
} from "@repo/contracts/cms/product";
import { InternalServerError } from "@repo/errors";

import { CURRENCY_MAP } from "../common";

import { PERIOD_UNIT_MAP } from "./enum-maps";

export const mapToPrice = (p: PrismaPrice): Price => ({
  id: p.id,
  amountCents: p.amountCents,
  currency: CURRENCY_MAP[p.currency],
  periodCount: p.periodCount,
  periodUnit: PERIOD_UNIT_MAP[p.periodUnit],
  autoRenew: p.autoRenew,
  isActive: p.isActive,
});

type ProductWithPrices = PrismaProduct & { prices: PrismaPrice[] };

const featureListSchema = z.array(productFeatureSchema);

export const parseFeatureList = (value: Prisma.JsonValue, productId: string): ProductFeature[] => {
  const parsed = featureListSchema.safeParse(value);

  if (!parsed.success) {
    throw new InternalServerError("A stored feature list does not match its shape", {
      productId,
      issues: parsed.error.issues,
    });
  }

  return parsed.data;
};

export const mapToAdminProduct = (p: ProductWithPrices): AdminProduct => ({
  id: p.id,
  slug: p.slug,
  title: p.title,
  description: p.description,
  features: parseFeatureList(p.featureList, p.id),
  imageUrl: p.imageUrl,
  isFeatured: p.isFeatured,
  isActive: p.isActive,
  prices: p.prices.map(mapToPrice),
  createdAt: p.createdAt,
  updatedAt: p.updatedAt,
});

export const mapToPublicProduct = (
  p: ProductWithPrices,
  translation: ProductTranslation | null = null,
): ServedProduct => {
  const product = mapToAdminProduct(p);
  const words = translation
    ? { ...translation, features: parseFeatureList(translation.featureList, p.id) }
    : product;

  return {
    ...product,
    title: words.title,
    description: words.description,
    features: words.features.map(({ text }) => text),
    servedLocale: translation?.locale ?? DEFAULT_LOCALE_CODE,
  };
};
