import { type z, type ZodTypeAny } from "zod";

import { parseResponse } from "@repo/api-routes";
import { type LocaleCode } from "@repo/contracts/cms/locale";

export type PageHandler = (locale: LocaleCode) => Promise<unknown>;

export const pageHandler =
  <TSchema extends ZodTypeAny>(
    schema: TSchema,
    read: (locale: LocaleCode) => Promise<z.input<TSchema>>,
  ): PageHandler =>
  async (locale) =>
    parseResponse(schema, await read(locale));
