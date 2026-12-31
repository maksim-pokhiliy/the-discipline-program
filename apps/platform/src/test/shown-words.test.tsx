import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { strangersOn } from "./shown-words";

describe("the search for words of the other language", () => {
  it("finds a text of the other set wherever a person meets it", () => {
    const { container } = render(
      <main>
        <p>Увійти</p>
        <p>Welcome, Марта</p>
        <button aria-label="Show password" />
        <span title="Close" />
      </main>,
    );

    expect(strangersOn(container, "uk")).toEqual(
      expect.arrayContaining(["Welcome", "Show password", "Close"]),
    );
  });

  it("finds an English word that no set holds", () => {
    const { container } = render(<p>Loading...</p>);

    expect(strangersOn(container, "uk")).toEqual(["Loading"]);
  });

  it("finds a Ukrainian text on an English page", () => {
    const { container } = render(<p>Щонайменше 12 символів</p>);

    expect(strangersOn(container, "en")).toEqual(
      expect.arrayContaining(["Щонайменше", "символів"]),
    );
  });

  it("passes over what is the same in both languages, the switch and given values", () => {
    const { container } = render(
      <main>
        <h1>The Discipline Program</h1>
        <label>Email</label>
        <p>Неправильний email або пароль</p>
        <a href="?lang=en">English</a>
        <p>Привіт, Anna</p>
      </main>,
    );

    expect(strangersOn(container, "uk", ["Anna"])).toEqual([]);
  });
});
