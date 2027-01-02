import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { SkipLink } from "@app/lib/components/layout";
import { languageOf } from "@app/test/queries";
import { renderOnSite } from "@app/test/render";
import {
  ENGLISH_SITE,
  UKRAINIAN_SITE,
  UKRAINIAN_SITE_IN_ENGLISH_WORDS,
} from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

describe("SkipLink", () => {
  it.each([
    { title: "Ukrainian", site: UKRAINIAN_SITE, label: "Перейти до вмісту", lang: null },
    { title: "English", site: ENGLISH_SITE, label: "Skip to content", lang: null },
    {
      title: "English on a Ukrainian page",
      site: UKRAINIAN_SITE_IN_ENGLISH_WORDS,
      label: "Skip to content",
      lang: "en",
    },
  ])(
    "leads to the content, named by the word the page is served with: $title",
    ({ site, label, lang }) => {
      renderOnSite(<SkipLink />, site);

      const link = screen.getByRole("link", { name: label });

      expect(link).toHaveAttribute("href", "#main-content");
      expect(languageOf(link)).toBe(lang);
    },
  );
});
