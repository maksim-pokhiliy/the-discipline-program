import { inspect } from "node:util";

import { vi } from "vitest";

import { signValue } from "@repo/api-routes";
import { type LocaleCode } from "@repo/contracts/cms/locale";
import { logger } from "@repo/shared";

import { setCookie } from "./cookies";
import { UK } from "./site.fixtures";

const HOUR_MS = 60 * 60 * 1_000;
const HOUR_SECONDS = HOUR_MS / 1_000;
const MAC_LENGTH = 43;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

export const SITE_SECRET = "test-revalidation-secret";
export const PREVIEW_COOKIE = "tdp-preview";
export const ENTRY_PURPOSE = "locale-preview-entry";
export const PASS_PURPOSE = "locale-preview-pass";

type Proof = { code?: string; purpose: string; secret?: string; msLeft?: number };
type NamedProof = [name: string, make: () => string];

export const signProof = ({
  code = UK,
  purpose,
  secret = SITE_SECRET,
  msLeft = HOUR_MS,
}: Proof): string =>
  signValue({ value: code, purpose, secret, expiresAt: new Date(Date.now() + msLeft) });

export const openPreviewOf = (code: LocaleCode): void => {
  setCookie(PREVIEW_COOKIE, signProof({ code, purpose: PASS_PURPOSE }));
};

const withLaterEnd = (signed: string): string =>
  signed.replace(/\.(\d+)\./, (_part, end) => `.${Number(end) + HOUR_SECONDS}.`);

const withAnotherLastCharacter = (signed: string): string =>
  `${signed.slice(0, -1)}${ALPHABET.charAt(ALPHABET.indexOf(signed.slice(-1)) ^ 1)}`;

export const NEVER_SIGNED: NamedProof[] = [
  ["a bare code", () => UK],
  ["the shared secret itself", () => SITE_SECRET],
  ["a proof without a signature", () => `${UK}.9999999999`],
  ["a proof with a made-up signature", () => `${UK}.9999999999.${"A".repeat(MAC_LENGTH)}`],
];

export const wronglySigned = (purpose: string, foreignPurpose: string): NamedProof[] => [
  [
    "a proof of another language altered to this one",
    () => signProof({ purpose, code: "pl" }).replace("pl", UK),
  ],
  ["a proof with a later end written in", () => withLaterEnd(signProof({ purpose }))],
  [
    "a proof with its last character changed",
    () => withAnotherLastCharacter(signProof({ purpose })),
  ],
  ["a proof that has ended", () => signProof({ purpose, msLeft: -HOUR_MS })],
  [
    "a proof signed with another secret",
    () => signProof({ purpose, secret: `${SITE_SECRET}-another` }),
  ],
  ["a proof signed for the other use", () => signProof({ purpose: foreignPurpose })],
];

export const WRONG_PASSES: NamedProof[] = [
  ...wronglySigned(PASS_PURPOSE, ENTRY_PURPOSE),
  ["a pass for English", () => signProof({ purpose: PASS_PURPOSE, code: "en" })],
  ["a pass for no language code", () => signProof({ purpose: PASS_PURPOSE, code: "UK" })],
];

type SetCookie = { name: string; value: string; attributes: Map<string, string> };

const pairOf = (text: string): [name: string, value: string] => {
  const [name = "", ...value] = text.split("=");

  return [name, value.join("=")];
};

export const readSetCookies = (response: Response): SetCookie[] =>
  response.headers.getSetCookie().map((line) => {
    const [first = "", ...rest] = line.split("; ");
    const [name, value] = pairOf(first);
    const attributes = new Map(
      rest.map(pairOf).map(([key, held]): [string, string] => [key.toLowerCase(), held]),
    );

    return { name, value, attributes };
  });

export const watchLog = (): (() => string) => {
  const spies = [
    ...(["debug", "info", "warn", "error"] as const).map((method) =>
      vi.spyOn(logger, method).mockImplementation(() => undefined),
    ),
    ...(["debug", "info", "log", "warn", "error"] as const).map((method) =>
      vi.spyOn(console, method).mockImplementation(() => undefined),
    ),
  ];

  return () => {
    const calls = spies.flatMap((spy): unknown[][] => spy.mock.calls);

    return calls.length === 0 ? "" : inspect(calls, { depth: 12 });
  };
};
