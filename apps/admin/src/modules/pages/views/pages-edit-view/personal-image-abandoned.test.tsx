import { act, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { PageSlug } from "@repo/contracts/cms/pages";

import type * as Api from "@app/lib/api";
import { clickButton } from "@app/test/interactions";
import { LOCALE_CATALOG } from "@app/test/locale.fixtures";
import { render } from "@app/test/render";

import { makePage, makeSectionRow } from "../../pages.fixtures";

const endpoints = vi.hoisted(() => ({
  listLocales: vi.fn<typeof Api.api.locales.list>(),
  getPageBySlug: vi.fn<typeof Api.api.pages.getPageBySlug>(),
  updateSection: vi.fn<typeof Api.api.pages.updateSection>(),
  deleteImage: vi.fn<typeof Api.api.upload.deleteImage>(),
}));

vi.mock("@app/lib/api", async () => {
  const actual = await vi.importActual<typeof Api>("@app/lib/api");

  return {
    ...actual,
    api: {
      ...actual.api,
      pages: {
        ...actual.api.pages,
        getPageBySlug: endpoints.getPageBySlug,
        updateSection: endpoints.updateSection,
      },
      locales: { ...actual.api.locales, list: endpoints.listLocales },
      upload: { ...actual.api.upload, deleteImage: endpoints.deleteImage },
    },
  };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const { PagesEditView } = await import("./index");

it("sends nothing when the editor is left after Remove without a save", async () => {
  endpoints.listLocales.mockResolvedValue(LOCALE_CATALOG);
  endpoints.getPageBySlug.mockResolvedValue(
    makePage(PageSlug.ABOUT, [
      makeSectionRow("about:personal", { title: "T", image: "https://example.com/fixture.png" }),
    ]),
  );
  endpoints.deleteImage.mockResolvedValue(undefined);

  const { unmount } = render(<PagesEditView slug={PageSlug.ABOUT} />);

  await screen.findByRole("img", { name: "Preview" });
  clickButton("Remove");
  await act(async () => undefined);
  unmount();

  expect(endpoints.deleteImage).not.toHaveBeenCalled();
  expect(endpoints.updateSection).not.toHaveBeenCalled();
});
