import { readdirSync, readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { canConnect, findFreePort, LOOPBACK } from "./local-ports";
import { type ResendStub, startResendStub } from "./resend-stub";

const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const REPO_ROOT = join(PACKAGE_ROOT, "../..");
const TEST_SUPPORT = join(PACKAGE_ROOT, "src/test") + sep;
const STUB_NAME = "resend-stub";
const CODE_FILE = /\.(ts|tsx|mts|cts|js|mjs|cjs)$/;
const TEST_FILE = /\.test\.tsx?$/;
const NOT_SOURCES = new Set(["node_modules", ".next", ".turbo", "dist", "coverage"]);
const OTHER_LOOPBACK = "127.0.0.2";

const manifestSchema = z.object({ exports: z.record(z.string()) });

const stubs: ResendStub[] = [];

const start = async (): Promise<ResendStub> => {
  const stub = await startResendStub({ port: await findFreePort() });

  stubs.push(stub);

  return stub;
};

const codeFilesIn = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);

    if (entry.isDirectory()) {
      return NOT_SOURCES.has(entry.name) ? [] : codeFilesIn(path);
    }

    return entry.isFile() && CODE_FILE.test(entry.name) ? [path] : [];
  });

const productionFiles = (): string[] =>
  ["apps", "packages"]
    .flatMap((directory) => codeFilesIn(join(REPO_ROOT, directory)))
    .filter((path) => !path.startsWith(TEST_SUPPORT) && !TEST_FILE.test(path));

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(stubs.splice(0).map((stub) => stub.stop()));
});

describe("the reach of the local mailbox", () => {
  it("is this machine alone", async () => {
    const { hostname, port } = new URL((await start()).url);
    const outside = Object.values(networkInterfaces())
      .flatMap((addresses) => addresses ?? [])
      .filter(({ internal, family }) => !internal && family === "IPv4")
      .map(({ address }) => address);
    const reached: string[] = [];

    for (const host of [OTHER_LOOPBACK, ...outside]) {
      if (await canConnect(host, Number(port))) {
        reached.push(host);
      }
    }

    expect(reached).toEqual([]);
    expect(hostname).toBe(LOOPBACK);
    expect(await canConnect(hostname, Number(port))).toBe(true);
  });

  it("starts outside production and refuses to start in it", async () => {
    vi.stubEnv("NODE_ENV", "development");
    await expect(start()).resolves.toBeDefined();

    vi.stubEnv("NODE_ENV", "production");
    await expect(start()).rejects.toThrow();
  });
});

describe("the place of the local mailbox in the code", () => {
  it("is outside every production file", () => {
    const files = productionFiles();

    expect(files).toContain(join(PACKAGE_ROOT, "src/infrastructure/email/email-sender.ts"));
    expect(files.filter((path) => readFileSync(path, "utf8").includes(STUB_NAME))).toEqual([]);
  });

  it("is outside the exports of the package", () => {
    const manifest = manifestSchema.parse(
      JSON.parse(readFileSync(join(PACKAGE_ROOT, "package.json"), "utf8")),
    );

    expect(Object.values(manifest.exports)).toContain("./src/test/helpers.ts");
    expect(JSON.stringify(manifest.exports)).not.toContain(STUB_NAME);
  });
});
