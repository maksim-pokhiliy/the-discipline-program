import { NextRequest } from "next/server";

import { proxy } from "@app/proxy";

export const ORIGIN = "https://platform.example.test";

const SESSION_COOKIE = "next-auth.session-token=synthetic-session";

type RequestOptions = {
  origin?: string;
  headers?: Record<string, string>;
  hasSession?: boolean;
};

export const askProxy = (
  address: string,
  { origin = ORIGIN, headers = {}, hasSession = false }: RequestOptions = {},
) =>
  proxy(
    new NextRequest(`${origin}${address}`, {
      headers: hasSession ? { ...headers, cookie: SESSION_COOKIE } : headers,
    }),
  );

type SetCookie = { value: string; attributes: Record<string, string> };

export const cookieOf = (response: Response, name: string): SetCookie | null => {
  const line = response.headers.getSetCookie().find((cookie) => cookie.startsWith(`${name}=`));

  if (line === undefined) {
    return null;
  }

  const [pair = "", ...attributes] = line.split(";").map((part) => part.trim());

  return {
    value: pair.slice(name.length + 1),
    attributes: Object.fromEntries(
      attributes.map((attribute) => {
        const [key = "", value = ""] = attribute.split("=");

        return [key.toLowerCase(), value.toLowerCase()];
      }),
    ),
  };
};
