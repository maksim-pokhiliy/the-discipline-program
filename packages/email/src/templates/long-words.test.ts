import { describe, expect, it } from "vitest";

import { renderEmail } from "../render";

import { addressChangedEmail } from "./address-changed";
import { addressLinkEmail } from "./address-link";
import { contactNotificationEmail } from "./contact-notification";
import { leadNotificationEmail } from "./lead-notification";

const ADDRESS = "alex@example.com";
const BROKEN_WORDS = "word-break:break-word";

describe("a word longer than a line", () => {
  it.each([
    [
      "the letter with a link",
      () =>
        renderEmail(addressLinkEmail, {
          address: ADDRESS,
          inviteUrl: "https://app.example.com/invite/token",
          expiresInHours: 72,
        }),
    ],
    [
      "the letter with a sign-in",
      () => renderEmail(addressChangedEmail, { address: ADDRESS, signInUrl: null }),
    ],
    [
      "the letter about a message",
      () =>
        renderEmail(contactNotificationEmail, {
          name: "Alex",
          contact: ADDRESS,
          program: null,
          message: "Hello",
        }),
    ],
  ])("is broken in %s", async (_name, render) => {
    expect((await render()).html).toContain(BROKEN_WORDS);
  });

  it("stays as before in the letter of a lead", async () => {
    const { html } = await renderEmail(leadNotificationEmail, {
      program: "base",
      contact: ADDRESS,
    });

    expect(html).not.toContain(BROKEN_WORDS);
  });
});
