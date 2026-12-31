import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { rememberLanguage, resetSignInMocks } from "@app/test/sign-in-mocks";
import { METADATA, openView, type ViewName } from "@app/test/sign-in-pages";

import { type PageSearchParams, readPageLanguage } from "./page-language";

vi.mock("next/headers", async () => (await import("@app/test/sign-in-mocks")).nextHeaders);
vi.mock("next/navigation", async () => (await import("@app/test/sign-in-mocks")).nextNavigation);
vi.mock("@repo/api-server/iam", async () => (await import("@app/test/sign-in-mocks")).iamOfPages);

const ENGLISH = { code: "en", tag: "en-GB" };
const UKRAINIAN = { code: "uk", tag: "uk-UA" };
const NOT_A_LANGUAGE = ["", "EN", "en-GB", "xx", "pl", "constructor", "__proto__"];

const languageOf = (query: PageSearchParams, cookie: string | null) => {
  rememberLanguage(cookie);

  return readPageLanguage(Promise.resolve(query));
};

beforeEach(() => {
  resetSignInMocks();
});

describe("the language of a page", () => {
  it("is Ukrainian when neither the address nor the browser names one", async () => {
    expect(await languageOf({ callbackUrl: "/athlete" }, null)).toEqual(UKRAINIAN);
  });

  it("is the one the browser chose last when the address names none", async () => {
    expect(await languageOf({}, "en")).toEqual(ENGLISH);
    expect(await languageOf({}, "uk")).toEqual(UKRAINIAN);
  });

  it("is the one of the address, whatever the browser chose", async () => {
    expect(await languageOf({ lang: "en" }, "uk")).toEqual(ENGLISH);
    expect(await languageOf({ lang: "uk" }, "en")).toEqual(UKRAINIAN);
    expect(await languageOf({ lang: "en" }, null)).toEqual(ENGLISH);
  });

  it.each(NOT_A_LANGUAGE)("passes over %j in the address and asks the browser", async (lang) => {
    expect(await languageOf({ lang }, "en")).toEqual(ENGLISH);
    expect(await languageOf({ lang }, null)).toEqual(UKRAINIAN);
  });

  it.each(NOT_A_LANGUAGE)("passes over %j in the cookie", async (cookie) => {
    expect(await languageOf({}, cookie)).toEqual(UKRAINIAN);
    expect(await languageOf({ lang: "en" }, cookie)).toEqual(ENGLISH);
  });

  it("looks at the first value only when the address repeats it", async () => {
    expect(await languageOf({ lang: ["en", "uk"] }, null)).toEqual(ENGLISH);
    expect(await languageOf({ lang: ["xx", "en"] }, null)).toEqual(UKRAINIAN);
    expect(await languageOf({ lang: ["xx", "uk"] }, "en")).toEqual(ENGLISH);
  });
});

const HEADINGS: [view: ViewName, ukrainian: string, english: string][] = [
  ["the sign-in", "Твоя дисципліна визначає твій успіх.", "Your Discipline dictates your success."],
  [
    "the forgotten password",
    "Вкажи email, і ми надішлемо посилання, щоб встановити новий пароль.",
    "Enter your email and we'll send you a reset link.",
  ],
  [
    "the invitation",
    "Встанови пароль, щоб активувати акаунт.",
    "Set your password to activate your account.",
  ],
  [
    "the dead link with a new letter",
    "Можливо, його строк минув або вже прийшов новіший лист.",
    "It may have expired, or a newer letter has replaced it.",
  ],
  [
    "the dead invitation",
    "Можливо, строк посилання минув або ним уже скористалися.",
    "This invite link may have expired or already been used.",
  ],
  ["the reset", "Придумай новий пароль для входу.", "Choose a new password for your account."],
  [
    "the dead reset link",
    "Можливо, строк посилання минув або ним уже скористалися.",
    "This password reset link may have expired or already been used.",
  ],
];

describe("each page without a sign-in", () => {
  it.each(HEADINGS)("speaks as it is asked: %s", async (view, ukrainian, english) => {
    const byDefault = await openView(view);

    expect(screen.getByText(ukrainian)).toBeInTheDocument();
    byDefault.unmount();

    rememberLanguage("en");

    const byCookie = await openView(view);

    expect(screen.getByText(english)).toBeInTheDocument();
    byCookie.unmount();

    await openView(view, { lang: "uk" });

    expect(screen.getByText(ukrainian)).toBeInTheDocument();
    expect(screen.queryByText(english)).not.toBeInTheDocument();
  });
});

describe("the title and the description of the document", () => {
  it.each(Object.entries(METADATA))("are in the language of the page: %s", async (...route) => {
    const [, metadataOf] = route;

    expect(await metadataOf({})).toMatchObject({
      title: "The Discipline Program",
      description: "Тренувальна платформа для тренерів і атлетів",
    });
    expect(await metadataOf({ lang: "en" })).toMatchObject({
      title: "The Discipline Program",
      description: "Coach & Athlete training platform",
    });
  });
});
