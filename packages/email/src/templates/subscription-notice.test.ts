import { describe, expect, it } from "vitest";

import { renderEmail } from "../render";

import { subscriptionNoticeEmail } from "./subscription-notice";

const PROFILE_URL = "https://platform.example.test/athlete/profile";
const LINK = /<a\b[^>]*\bhref="([^"]*)"[^>]*>(.*?)<\/a>/gs;
const TAG = /<[^>]*>/g;
const MSO_ONLY = /<!--\[if mso\]>.*?<!\[endif\]-->/gs;

const NOTICE = {
  subject: "Payment failed: Strength Block",
  paragraphs: [
    "We could not charge your card for Strength Block.",
    "Your access stays open for 48 hours until 12 March 2027, 14:05 Kyiv time. We will try the same card once more after 11 March 2027, 14:05 Kyiv time.",
    "To keep your access, open your profile and try the card again, or pay with a new one.",
  ],
  profileUrl: PROFILE_URL,
};

const placesOf = (whole: string, parts: string[]): number[] =>
  parts.map((part) => whole.indexOf(part));

describe("the email of a subscription", () => {
  it("holds the greeting without a name, every paragraph in order and the address of the profile, in html and in text", async () => {
    const { subject, html, text } = await renderEmail(subscriptionNoticeEmail, NOTICE);
    const parts = ["Hi,", ...NOTICE.paragraphs, "Open your profile", PROFILE_URL];

    expect(subject).toBe(NOTICE.subject);

    for (const whole of [html, text]) {
      expect(parts.filter((part) => !whole.includes(part))).toEqual([]);
    }

    const inText = placesOf(text, ["Hi,", ...NOTICE.paragraphs, "Open your profile"]);

    expect(inText).toEqual([...inText].sort((one, other) => one - other));
  });

  it("has the subject as its heading", async () => {
    const { html } = await renderEmail(subscriptionNoticeEmail, NOTICE);
    const headings = [...html.matchAll(/<h\d\b[^>]*>(.*?)<\/h\d>/gs)].map(([, words]) => words);

    expect(headings).toEqual([NOTICE.subject]);
  });

  it("leads to the profile and nowhere else, by the button and by the address under it", async () => {
    const { html } = await renderEmail(subscriptionNoticeEmail, NOTICE);
    const links = [...html.matchAll(LINK)].map(([, href, words = ""]) => ({
      href,
      words: words.replace(MSO_ONLY, "").replace(TAG, "").trim(),
    }));

    expect(links).toEqual([
      { href: PROFILE_URL, words: "Open your profile" },
      { href: PROFILE_URL, words: PROFILE_URL },
    ]);
  });

  it("escapes a title with markup in html and leaves it plain in the subject and the text", async () => {
    const title = "<b>Strength</b> & Core";
    const subject = `Cancelled: ${title}`;
    const paragraph = `You cancelled ${title}. There will be no further charge.`;
    const rendered = await renderEmail(subscriptionNoticeEmail, {
      subject,
      paragraphs: [paragraph],
      profileUrl: PROFILE_URL,
    });

    expect(rendered.subject).toBe(subject);
    expect(rendered.text).toContain(paragraph);
    expect(rendered.html).toContain(
      "You cancelled &lt;b&gt;Strength&lt;/b&gt; &amp; Core. There will be no further charge.",
    );
    expect(rendered.html).not.toContain("<b>Strength</b>");
  });
});
