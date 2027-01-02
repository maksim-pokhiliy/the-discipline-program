import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setViewportWidth } from "@app/test/browser";
import {
  DESKTOP_WIDTH_PX,
  languageLinks,
  languageList,
  openSwitch,
  PHONE_WIDTH_PX,
  renderHeaderAt,
  switchButton,
} from "@app/test/language-switch";
import { clickLikeAPointer, press, settle, stayOnThePage } from "@app/test/queries";
import { UKRAINIAN_SITE } from "@app/test/site.fixtures";

vi.mock("@repo/env/base", async () => (await import("@app/test/mocks")).buildBaseEnvMock());
vi.mock("next/navigation", async () => (await import("@app/test/mocks")).buildNextNavigationMock());

const LABEL = "Змінити мову";

const elsewhere = (): HTMLElement => screen.getByLabelText("elsewhere");

const renderOpenSwitch = async (): Promise<void> => {
  renderHeaderAt("/uk/about", UKRAINIAN_SITE);
  openSwitch(LABEL);
  await settle();

  expect(languageList(LABEL)).toBeVisible();
};

const expectClosed = async (): Promise<void> => {
  await waitFor(() => {
    expect(languageList(LABEL)).not.toBeVisible();
  });
  expect(switchButton(LABEL)).toHaveAttribute("aria-expanded", "false");
};

let release: () => void;

beforeEach(() => {
  setViewportWidth(DESKTOP_WIDTH_PX);
  release = stayOnThePage();
});

afterEach(() => {
  release();
});

describe("closing the language switch", () => {
  it.each([
    { place: "on the button", find: () => switchButton(LABEL) },
    { place: "on a row", find: () => languageLinks(LABEL)[0] },
    { place: "elsewhere on the page", find: elsewhere },
  ])("with Escape takes the focus to the button when it was $place", async ({ find }) => {
    await renderOpenSwitch();
    find()?.focus();
    press(document.activeElement ?? document.body, "Escape");

    await expectClosed();
    expect(switchButton(LABEL)).toHaveFocus();
  });

  it("happens with a click outside", async () => {
    await renderOpenSwitch();
    clickLikeAPointer(elsewhere());

    await expectClosed();
  });

  it("happens with a click on a link", async () => {
    await renderOpenSwitch();
    fireEvent.click(screen.getByRole("link", { name: "English" }));

    await expectClosed();
  });

  it("happens with a second click on the button", async () => {
    await renderOpenSwitch();
    clickLikeAPointer(switchButton(LABEL));

    await expectClosed();
  });

  it("happens when the drawer opens", async () => {
    setViewportWidth(PHONE_WIDTH_PX);
    await renderOpenSwitch();

    const list = languageList(LABEL);

    fireEvent.click(screen.getByRole("button", { name: "Відкрити меню" }));

    expect(screen.getByRole("button", { name: "Закрити меню" })).toBeVisible();
    await waitFor(() => {
      expect(list).not.toBeVisible();
    });
  });
});

describe("the button of the language switch", () => {
  it.each([
    { width: 1280, name: `${LABEL}: Українська` },
    { width: 1279, name: LABEL },
    { width: 900, name: LABEL },
    { width: 899, name: LABEL },
  ])("is named $name at $width px", ({ width, name }) => {
    setViewportWidth(width);
    renderHeaderAt("/uk", UKRAINIAN_SITE);

    expect(switchButton(LABEL)).toHaveAccessibleName(name);
  });

  it("stands before the menu button below 900 px", () => {
    setViewportWidth(899);
    renderHeaderAt("/uk", UKRAINIAN_SITE);

    expect(screen.getAllByRole("button")).toEqual([
      switchButton(LABEL),
      screen.getByRole("button", { name: "Відкрити меню" }),
    ]);
  });
});
