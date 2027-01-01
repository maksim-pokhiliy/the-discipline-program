import { screen } from "@testing-library/react";
import { notFound } from "next/navigation";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { type LocaleCode, type PublicLocale } from "@repo/contracts/cms/locale";
import { PageSlug, SECTION_DEFAULTS } from "@repo/contracts/cms/pages";

import { defineSitePage, englishRoute, localizedRoute } from "@app/lib/routes";
import { failureOf, isNotFoundSignal } from "@app/test/next-signals";
import { renderPlain } from "@app/test/render";
import { ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE } from "@app/test/site.fixtures";

const { getEnabledLocales } = vi.hoisted(() => ({
  getEnabledLocales: vi.fn<() => Promise<PublicLocale[]>>(),
}));

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("@repo/api-server/cms", () => ({
  cmsLocalePublicApi: { getEnabledLocales },
  cmsPagesPublicApi: { getSitePage: vi.fn() },
}));

type FakeData = { heading: string; seo: { title: string; description: string } | null };
type FakeContentProps = { data: FakeData; locale: LocaleCode };

const DATA: FakeData = { heading: "Loaded", seo: { title: "Stored title", description: "Stored" } };
const ABOUT_DEFAULTS = SECTION_DEFAULTS["about:seo"];

const read = vi.fn<(locale: LocaleCode) => Promise<FakeData>>();

const FakeContent = ({ data, locale }: FakeContentProps) => (
  <h1>
    {data.heading} in {locale}
  </h1>
);

const fakePage = () => defineSitePage({ slug: PageSlug.ABOUT, read, Content: FakeContent });
const at = (locale: string) => ({ params: Promise.resolve({ locale }) });

beforeEach(() => {
  read.mockReset().mockResolvedValue(DATA);
  getEnabledLocales.mockReset().mockResolvedValue([ENGLISH_LANGUAGE, UKRAINIAN_LANGUAGE]);
});

describe("englishRoute", () => {
  it("reads and renders the page in English", async () => {
    renderPlain(await englishRoute(fakePage()).Page());

    expect(screen.getByRole("heading", { name: "Loaded in en" })).toBeInTheDocument();
    expect(read).toHaveBeenCalledWith("en");
  });

  it("takes the metadata from the page's seo section", async () => {
    expect(await englishRoute(fakePage()).generateMetadata()).toMatchObject({
      title: "Stored title",
      description: "Stored",
      openGraph: { url: "https://site.test/about" },
    });
  });

  it("gives the page's default metadata when its content cannot be read, and lets the page fail", async () => {
    const failure = new Error("Synthetic content failure");

    read.mockRejectedValue(failure);

    expect(await englishRoute(fakePage()).generateMetadata()).toMatchObject({
      title: ABOUT_DEFAULTS.title,
      description: ABOUT_DEFAULTS.description,
    });
    expect(await failureOf(() => englishRoute(fakePage()).Page())).toBe(failure);
  });

  it("passes on a not-found of the read instead of hiding it behind default metadata", async () => {
    read.mockImplementation(async () => notFound());

    const failure = await failureOf(() => englishRoute(fakePage()).generateMetadata());

    expect(isNotFoundSignal(failure), String(failure)).toBe(true);
  });
});

describe("localizedRoute", () => {
  it("reads and renders the page in the language of its address", async () => {
    renderPlain(await localizedRoute(fakePage()).Page(at("uk")));

    expect(screen.getByRole("heading", { name: "Loaded in uk" })).toBeInTheDocument();
    expect(read).toHaveBeenCalledWith("uk");
  });

  it("gives the metadata the address of the page in its language", async () => {
    expect(await localizedRoute(fakePage()).generateMetadata(at("uk"))).toMatchObject({
      title: "Stored title",
      openGraph: { url: "https://site.test/uk/about" },
    });
  });

  it.each(["pl", "en", "UK"])(
    "answers not found from the metadata of a refused address: %s",
    async (segment) => {
      const failure = await failureOf(() =>
        localizedRoute(fakePage()).generateMetadata(at(segment)),
      );

      expect(isNotFoundSignal(failure), String(failure)).toBe(true);
      expect(read).not.toHaveBeenCalled();
    },
  );

  it("gives the page's default metadata when its content cannot be read", async () => {
    read.mockRejectedValue(new Error("Synthetic content failure"));

    expect(await localizedRoute(fakePage()).generateMetadata(at("uk"))).toMatchObject({
      title: ABOUT_DEFAULTS.title,
      description: ABOUT_DEFAULTS.description,
    });
  });
});
