import { z } from "zod";

import { localeCodeSchema } from "../locale";

const servedLocaleSchema = localeCodeSchema.nullable();

export const SERVED_LOCALES_SCHEMAS = {
  home: z.object({
    hero: servedLocaleSchema,
    whyChoose: servedLocaleSchema,
    storefront: servedLocaleSchema,
    reviews: servedLocaleSchema,
    contact: servedLocaleSchema,
    seo: servedLocaleSchema,
  }),
  storefront: z.object({
    hero: servedLocaleSchema,
    grid: servedLocaleSchema,
    cta: servedLocaleSchema,
    seo: servedLocaleSchema,
  }),
  about: z.object({
    hero: servedLocaleSchema,
    journey: servedLocaleSchema,
    credentials: servedLocaleSchema,
    personal: servedLocaleSchema,
    cta: servedLocaleSchema,
    seo: servedLocaleSchema,
  }),
  blog: z.object({
    hero: servedLocaleSchema,
    grid: servedLocaleSchema,
    seo: servedLocaleSchema,
  }),
  contact: z.object({
    hero: servedLocaleSchema,
    form: servedLocaleSchema,
    seo: servedLocaleSchema,
  }),
  faq: z.object({
    hero: servedLocaleSchema,
    content: servedLocaleSchema,
    cta: servedLocaleSchema,
    seo: servedLocaleSchema,
  }),
  offer: z.object({
    hero: servedLocaleSchema,
    requisites: servedLocaleSchema,
    terms: servedLocaleSchema,
    seo: servedLocaleSchema,
  }),
  site: z.object({
    navigation: servedLocaleSchema,
    footer: servedLocaleSchema,
    leadForm: servedLocaleSchema,
    errors: servedLocaleSchema,
  }),
} as const;
