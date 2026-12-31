import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { type RenderedEmail, renderEmail } from "../render";
import { LINK, LINK_URL, NEWCOMER, PAID, PROFILE_URL, RESET_URL } from "../test/letter-facts";

import { invitationEmail } from "./invitation";
import { leadNotificationEmail } from "./lead-notification";
import { passwordResetEmail } from "./password-reset";
import { subscriptionNoticeEmail } from "./subscription-notice";
import { activeWording, newcomerWording } from "./subscription-wording";

const LEAD = { program: "strength-base", contact: "tg:@athlete" };

const digestOf = (whole: string): string => createHash("sha256").update(whole).digest("hex");

const digestsOf = ({ subject, html, text }: RenderedEmail) => ({
  subject,
  html: digestOf(html),
  text: digestOf(text),
});

const LETTERS: [name: string, render: () => Promise<RenderedEmail>, digests: object][] = [
  [
    "the lead without a message",
    () => renderEmail(leadNotificationEmail, LEAD),
    {
      subject: "New program lead",
      html: "12d1e47561c8c1f70d1fcc703325b7a73521494731c7242fd057d76991c21342",
      text: "0653261aca14f2d2bb5e77fd526807925e50285b4b2f5d46a0ad2f7d51c94088",
    },
  ],
  [
    "the lead with a message",
    () => renderEmail(leadNotificationEmail, { ...LEAD, message: "I want to join" }),
    {
      subject: "New program lead",
      html: "fe503808234f22ad2fe623e41af2690d95503f5fec48d5812ca4460ef4c82d34",
      text: "28c0efbf3e81f4545f366e1a39db8372d544c97704f717f7cab635585023527d",
    },
  ],
  [
    "the lead with a name, lines and markup",
    () =>
      renderEmail(leadNotificationEmail, {
        ...LEAD,
        recipientName: "Denys",
        message: "one\ntwo\r\n\n<b>four</b> & more",
      }),
    {
      subject: "New program lead",
      html: "ac7fe8a9bc02c4e706712c2dcef0ae6c5441e5745787e90c8008a303309ad47a",
      text: "7415293b480318bcdd2e899d308531af22c4aadb0cb38bea0cd3ea949def96ff",
    },
  ],
  [
    "the invitation in English",
    () =>
      renderEmail(invitationEmail, {
        inviteUrl: LINK_URL,
        recipientName: "Anna",
        expiresInHours: 72,
      }),
    {
      subject: "You've been invited",
      html: "f1ca005b0fd0c7545a385682dfc5cc0c29d8f491f59cb6c5201e26e4888b75d5",
      text: "ab33ad8e5d4b54a04e45c8091cd9ce12a5ce6ac8790dd4ae1b7f7baf4e3259d2",
    },
  ],
  [
    "the invitation in Ukrainian",
    () => renderEmail(invitationEmail, { inviteUrl: LINK_URL, expiresInHours: 72, language: "uk" }),
    {
      subject: "Запрошення до The Discipline Program",
      html: "fd02c57cdf285af4633e9dd785e43fb1b6d542181658515d5adbcf201c3e4b6a",
      text: "2c4af0bd5b46b7b8b49eb2212e2936551778dc1364ab02698289a7adf3042df5",
    },
  ],
  [
    "the reset in English",
    () =>
      renderEmail(passwordResetEmail, {
        resetUrl: RESET_URL,
        recipientName: "Anna",
        expiresInHours: 1,
      }),
    {
      subject: "Reset your password",
      html: "c858a2aa71f3bcfdf557cd5a05ed423c6acab096a79fe89b258ae5b1e9b6e74c",
      text: "7b593a29443c1b893bf6a90fcb422b46f5958e5b1bf12f8b86db05675f612e1f",
    },
  ],
  [
    "the reset in Ukrainian",
    () =>
      renderEmail(passwordResetEmail, { resetUrl: RESET_URL, expiresInHours: 1, language: "uk" }),
    {
      subject: "Встанови новий пароль",
      html: "d901588bdcff3f06130df6575fa485746424f7a400bb637d42850c3b881c23b6",
      text: "e7d658ae05ebe9e6222633850cc6bb4543c52c1dec6a4c5e8ee7e4c60ea837b6",
    },
  ],
  [
    "the letter of a payment",
    () => renderEmail(subscriptionNoticeEmail, { ...activeWording(PAID), profileUrl: PROFILE_URL }),
    {
      subject: "Payment received: База сили",
      html: "f84fec36f3f94ebc280f1009842804e35e72d3300283a6f648d4026af157136e",
      text: "60a5c6d0f3391b273f268d64d11773b155546b42cd8eb2ce531ee9546dc94750",
    },
  ],
  [
    "the letter of a payment with a link, in Ukrainian",
    () =>
      renderEmail(subscriptionNoticeEmail, {
        ...newcomerWording(NEWCOMER, "uk"),
        profileUrl: PROFILE_URL,
        passwordLink: LINK,
        language: "uk",
      }),
    {
      subject: "Оплату отримано: База сили",
      html: "0d8b0e4c4d5185952c472ae09e9132020d2fbfc6a9134d0c0a1bc5b99a7b0205",
      text: "f54d9a6be47800861371aa48aa8f8061e163889a651c888894d3b6d858452e58",
    },
  ],
];

describe("a letter of before this change", () => {
  it.each(LETTERS)("is the same byte for byte: %s", async (_name, render, digests) => {
    expect(digestsOf(await render())).toEqual(digests);
  });
});
