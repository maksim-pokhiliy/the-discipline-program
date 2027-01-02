import { type ReactElement } from "react";

import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { z } from "zod";

import { type FaqPageData } from "@repo/contracts/cms/pages";

import { AboutPageContent } from "@app/modules/about";
import { FaqPageContent } from "@app/modules/faq";
import { HomePageContent } from "@app/modules/home";
import { StorefrontProgramsPageContent } from "@app/modules/storefront";
import { setMockAddress } from "@app/test/mocks";
import {
  buildAboutPage,
  buildFaqPage,
  buildHomePage,
  buildStorefrontPage,
} from "@app/test/page-data.fixtures";
import { renderOnSite } from "@app/test/render";
import { ENGLISH_SITE, UKRAINIAN_SITE } from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

type FaqItems = NonNullable<FaqPageData["content"]>["items"];
type Timeline = NonNullable<ReturnType<typeof buildAboutPage>["journey"]>["timeline"];

const structuredDataSchema = z.object({ "@type": z.string() }).passthrough();

const structuredDataOf = (container: HTMLElement, type: string): unknown[] =>
  [...container.querySelectorAll('script[type="application/ld+json"]')]
    .map((script) => structuredDataSchema.parse(JSON.parse(script.textContent ?? "null")))
    .filter((block) => block["@type"] === type);

const questionOf = (name: string, text: string) => ({
  "@type": "Question",
  name,
  acceptedAnswer: { "@type": "Answer", text },
});

const faqWith = (items: FaqItems): ReactElement => (
  <FaqPageContent
    data={{ ...buildFaqPage("uk"), content: { title: "Відповіді", items } }}
    locale="uk"
  />
);

const journeyWith = (timeline: Timeline): ReactElement => (
  <AboutPageContent
    data={{ ...buildAboutPage("uk"), journey: { title: "Шлях", timeline } }}
    locale="uk"
  />
);

const keyWarningsIn = (logged: MockInstance<typeof console.error>): unknown[][] =>
  logged.mock.calls.filter((call) => call.some((part) => String(part).includes("key")));

beforeEach(() => {
  vi.restoreAllMocks();
  setMockAddress("/uk");
});

describe("items that repeat", () => {
  it("are both on the page for two steps of one year, without a key warning", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

    renderOnSite(
      journeyWith([
        { id: "a", year: "2019", title: "Перший зал" },
        { id: "b", year: "2019", title: "Перша команда" },
      ]),
      UKRAINIAN_SITE,
    );

    expect(screen.getByText("Перший зал")).toBeInTheDocument();
    expect(screen.getByText("Перша команда")).toBeInTheDocument();
    expect(keyWarningsIn(logged)).toEqual([]);
  });

  it("are both on the page for one question asked twice, without a key warning", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

    renderOnSite(
      faqWith([
        { id: "a", question: "Скільки днів?", answer: "Чотири" },
        { id: "b", question: "Скільки днів?", answer: "Іноді п’ять" },
      ]),
      UKRAINIAN_SITE,
    );

    expect(screen.getAllByText("Скільки днів?")).toHaveLength(2);
    expect(keyWarningsIn(logged)).toEqual([]);
  });

  it("are on the page without an id as well", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

    renderOnSite(
      <>
        {journeyWith([{ year: "2019", title: "Перший зал" }, { year: "2019" }])}
        {faqWith([{ question: "Скільки днів?" }, { question: "Скільки днів?" }])}
      </>,
      UKRAINIAN_SITE,
    );

    expect(screen.getAllByText("2019")).toHaveLength(2);
    expect(screen.getAllByText("Скільки днів?")).toHaveLength(2);
    expect(keyWarningsIn(logged)).toEqual([]);
  });
});

describe("the structured data of the questions", () => {
  it("holds the complete items alone while the page shows them all", () => {
    const { container } = renderOnSite(
      faqWith([
        { id: "a", question: "Скільки днів?", answer: "Чотири" },
        { id: "b", question: "Без відповіді?" },
        { id: "c", question: "З порожньою відповіддю?", answer: "  " },
        { id: "d", answer: "Без питання" },
        { id: "e", question: "", answer: "З порожнім питанням" },
      ]),
      UKRAINIAN_SITE,
    );

    expect(structuredDataOf(container, "FAQPage")).toEqual([
      expect.objectContaining({ mainEntity: [questionOf("Скільки днів?", "Чотири")] }),
    ]);
    expect(screen.getByText("Без відповіді?")).toBeInTheDocument();
    expect(screen.getByText("З порожньою відповіддю?")).toBeInTheDocument();
    expect(screen.getByText("Без питання")).toBeInTheDocument();
    expect(screen.getByText("З порожнім питанням")).toBeInTheDocument();
  });

  it.each([
    { state: "no item is complete", items: [{ id: "a", question: "Без відповіді?" }] },
    { state: "there is no item", items: [] },
    { state: "the items are absent", items: undefined },
  ])("is left out when $state", ({ items }) => {
    const { container } = renderOnSite(faqWith(items), UKRAINIAN_SITE);

    expect(screen.getByRole("heading", { name: "Відповіді" })).toBeInTheDocument();
    expect(structuredDataOf(container, "FAQPage")).toEqual([]);
  });
});

describe("the structured list of programs", () => {
  it.each([
    { page: "Ukrainian home", ui: <HomePageContent data={buildHomePage("uk")} locale="uk" /> },
    {
      page: "Ukrainian storefront",
      ui: <StorefrontProgramsPageContent data={buildStorefrontPage("uk")} locale="uk" />,
    },
  ])("leads to the Ukrainian storefront on the $page page", ({ ui }) => {
    const { container } = renderOnSite(ui, UKRAINIAN_SITE);

    expect(structuredDataOf(container, "ItemList")).toEqual([
      expect.objectContaining({
        itemListElement: [expect.objectContaining({ url: "https://site.test/uk/storefront" })],
      }),
    ]);
  });

  it("leads to the English storefront on the English home page", () => {
    const { container } = renderOnSite(
      <HomePageContent data={buildHomePage("en")} locale="en" />,
      ENGLISH_SITE,
    );

    expect(structuredDataOf(container, "ItemList")).toEqual([
      expect.objectContaining({
        itemListElement: [expect.objectContaining({ url: "https://site.test/storefront" })],
      }),
    ]);
  });
});

describe("the stars of a review", () => {
  it.each([
    { page: "Ukrainian", locale: "uk", site: UKRAINIAN_SITE },
    { page: "English", locale: "en", site: ENGLISH_SITE },
  ] as const)("are named in digits on the $page page", ({ locale, site }) => {
    renderOnSite(<HomePageContent data={buildHomePage(locale)} locale={locale} />, site);

    expect(screen.getByRole("img", { name: "5 / 5" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /stars/i })).not.toBeInTheDocument();
  });
});
