import { type NextResponse } from "next/server";

import { type LocaleCode } from "@repo/contracts/cms/locale";

export const readPreviewedCode = async (): Promise<LocaleCode | null> => {
  throw new Error("readPreviewedCode is not implemented");
};

export const grantPreview = (
  _response: NextResponse,
  _code: LocaleCode,
  _request: Request,
): void => {
  throw new Error("grantPreview is not implemented");
};

export const endPreview = (_response: NextResponse, _request: Request): void => {
  throw new Error("endPreview is not implemented");
};
