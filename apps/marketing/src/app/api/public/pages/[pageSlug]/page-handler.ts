import { type z, type ZodTypeAny } from "zod";

import { type LocaleCode } from "@repo/contracts/cms/locale";

export type PageHandler = (locale: LocaleCode) => Promise<unknown>;

export const pageHandler = <TSchema extends ZodTypeAny>(
  _schema: TSchema,
  _read: (locale: LocaleCode) => Promise<z.input<TSchema>>,
): PageHandler => {
  throw new Error("pageHandler is not implemented");
};
