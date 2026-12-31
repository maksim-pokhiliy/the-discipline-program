import crypto from "node:crypto";

import { sha256Hex } from "../../utils";

const TOKEN_BYTES = 32;

export const generatePlainToken = (): string =>
  crypto.randomBytes(TOKEN_BYTES).toString("base64url");

export const hashPlainToken = (plainToken: string): string => sha256Hex(plainToken);
