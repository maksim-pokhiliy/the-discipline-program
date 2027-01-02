import { expect, it, vi } from "vitest";

const storage = vi.hoisted(() => ({ isLoaded: false }));

vi.mock("../storage/upload", () => {
  storage.isLoaded = true;

  return { storageUploadAdminApi: {} };
});

it("loads the CMS endpoints without the storage endpoints", async () => {
  const cms = await import("./index");

  expect(cms.createCmsPagesAdminApi).toBeTypeOf("function");
  expect(storage.isLoaded).toBe(false);
});
