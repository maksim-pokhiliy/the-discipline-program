import { describe, expect, it, vi } from "vitest";

import { limitedField } from "@app/lib/forms";

const EMOJI = "\u{1F4AA}";

const valueGivenToTheForm = async (value: string, maxLength: number): Promise<string> => {
  const input = document.createElement("textarea");
  const given: string[] = [];
  const field = limitedField(
    {
      name: "message",
      ref: vi.fn(),
      onBlur: vi.fn(),
      onChange: async () => {
        given.push(input.value);
      },
    },
    maxLength,
  );

  input.value = value;
  await field.onChange({ target: input });

  return given.join("|");
};

describe("limitedField", () => {
  it.each([
    { title: "a text at the limit whole", value: "abcd", kept: "abcd" },
    { title: "the first characters of a longer one", value: "abcde", kept: "abcd" },
    { title: "no half of a character at the cut", value: `abc${EMOJI}`, kept: "abc" },
  ])("gives the form $title", async ({ value, kept }) => {
    expect(await valueGivenToTheForm(value, 4)).toBe(kept);
  });
});
