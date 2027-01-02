import { createHmac, hkdfSync } from "node:crypto";

import { isSameSecret } from "./same-secret";

const MS_PER_SECOND = 1000;
const KEY_BYTES = 32;
const SIGNED_VALUE = /^(?<value>[\w-]+)\.(?<expires>\d+)\.(?<mac>[\w-]{43})$/;

const keyInfoOf = (purpose: string): string => `tdp:${purpose}:v1`;

const macOf = (content: string, purpose: string, secret: string): string => {
  const key = hkdfSync("sha256", secret, "", keyInfoOf(purpose), KEY_BYTES);

  return createHmac("sha256", Buffer.from(key)).update(content).digest("base64url");
};

export const signValue = ({
  value,
  purpose,
  secret,
  expiresAt,
}: {
  value: string;
  purpose: string;
  secret: string;
  expiresAt: Date;
}): string => {
  const content = `${value}.${Math.floor(expiresAt.getTime() / MS_PER_SECOND)}`;

  return `${content}.${macOf(content, purpose, secret)}`;
};

export const readSignedValue = ({
  signed,
  purpose,
  secret,
  now,
}: {
  signed: string;
  purpose: string;
  secret: string | undefined;
  now: Date;
}): string | null => {
  const { value, expires, mac } = SIGNED_VALUE.exec(signed)?.groups ?? {};

  if (!secret || value === undefined || expires === undefined || mac === undefined) {
    return null;
  }

  if (!isSameSecret(mac, macOf(`${value}.${expires}`, purpose, secret))) {
    return null;
  }

  return Number(expires) * MS_PER_SECOND > now.getTime() ? value : null;
};
