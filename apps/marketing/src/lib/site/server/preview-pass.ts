import { cache } from "react";

import { cookies } from "next/headers";
import { type NextResponse } from "next/server";

import { readSignedValue, signValue } from "@repo/api-routes";
import { DEFAULT_LOCALE_CODE, type LocaleCode, localeCodeSchema } from "@repo/contracts/cms/locale";
import { baseEnv } from "@repo/env/base";

const PASS_COOKIE = "tdp-preview";
const PASS_PURPOSE = "locale-preview-pass";
const PASS_LIFETIME_SECONDS = 8 * 60 * 60;
const MS_PER_SECOND = 1000;

type PassCookie = {
  path: string;
  maxAge: number;
  sameSite: "lax";
  httpOnly: boolean;
  secure: boolean;
};

const passCookieOf = (request: Request, maxAge: number): PassCookie => ({
  path: "/",
  maxAge,
  sameSite: "lax",
  httpOnly: true,
  secure: new URL(request.url).protocol === "https:",
});

export const readPreviewProof = (signed: string, purpose: string): LocaleCode | null => {
  const value = readSignedValue({
    signed,
    purpose,
    secret: baseEnv.REVALIDATE_SECRET,
    now: new Date(),
  });
  const code = localeCodeSchema.safeParse(value);

  return code.success && code.data !== DEFAULT_LOCALE_CODE ? code.data : null;
};

export const readPreviewedCode = cache(async (): Promise<LocaleCode | null> => {
  const pass = (await cookies()).get(PASS_COOKIE);

  return pass === undefined ? null : readPreviewProof(pass.value, PASS_PURPOSE);
});

export const grantPreview = (response: NextResponse, code: LocaleCode, request: Request): void => {
  const secret = baseEnv.REVALIDATE_SECRET;

  if (!secret) {
    return;
  }

  const pass = signValue({
    value: code,
    purpose: PASS_PURPOSE,
    secret,
    expiresAt: new Date(Date.now() + PASS_LIFETIME_SECONDS * MS_PER_SECOND),
  });

  response.cookies.set(PASS_COOKIE, pass, passCookieOf(request, PASS_LIFETIME_SECONDS));
};

export const endPreview = (response: NextResponse, request: Request): void => {
  response.cookies.set(PASS_COOKIE, "", passCookieOf(request, 0));
};
