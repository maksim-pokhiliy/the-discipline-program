import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { EmailPort, SendEmailInput } from "@repo/email";

import { findFreePort } from "./local-ports";
import { type ResendStub, startResendStub } from "./resend-stub";

const LINK = /<a\b[^>]*\bhref="([^"]*)"[^>]*>(.*?)<\/a>/gs;
const TAG = /<[^>]*>/g;

type Mailbox = { stub: ResendStub; mail: EmailPort };

let opened: Promise<Mailbox> | null = null;

const openMailbox = async (): Promise<Mailbox> => {
  const stub = await startResendStub({ port: await findFreePort() });

  vi.stubEnv("RESEND_BASE_URL", stub.url);

  const { createResendEmailService } = await import("@repo/email");

  return { stub, mail: createResendEmailService({ apiKey: "any-word" }) };
};

const useMailbox = (): Promise<Mailbox> => {
  opened ??= openMailbox();

  return opened;
};

afterAll(async () => {
  vi.unstubAllEnvs();

  const [mailbox] = await Promise.allSettled([opened]);

  if (mailbox.status === "fulfilled") {
    await mailbox.value?.stub.stop();
  }
});

let recipient: string;

beforeEach(() => {
  recipient = `test-${crypto.randomUUID()}@test.local`;
});

const emailWith = (subject: string, idempotencyKey?: string): SendEmailInput => ({
  from: { email: "noreply@example.test" },
  to: { email: recipient },
  subject,
  html: `<!DOCTYPE html><html><body><p>The words of ${subject}</p></body></html>`,
  text: `The words of ${subject}`,
  ...(idempotencyKey === undefined ? {} : { idempotencyKey }),
});

type Listed = { address: string; words: string };

const readList = async ({ stub }: Mailbox): Promise<Listed[]> => {
  const response = await fetch(`${stub.url}/`);

  expect(response.status).toBe(200);
  expect(response.headers.get("content-type")).toMatch(/^text\/html/);

  return [...(await response.text()).matchAll(LINK)]
    .map(([, href = "", words = ""]) => ({
      address: new URL(href, stub.url).href,
      words: words.replace(TAG, " "),
    }))
    .filter(({ words }) => words.includes(recipient));
};

const subjectsOf = (listed: Listed[]): string[] =>
  listed.map(({ words }) => /Email \d/.exec(words)?.[0] ?? words);

describe("the local mailbox", () => {
  it("lists what the real client sent, newest first, and each link shows that email", async () => {
    const mailbox = await useMailbox();
    const { mail } = mailbox;

    await mail.send(emailWith("Email 1", `key-1-${recipient}`));
    await mail.send(emailWith("Email 2", `key-2-${recipient}`));

    const listed = await readList(mailbox);

    expect(subjectsOf(listed)).toEqual(["Email 2", "Email 1"]);

    for (const { address, words } of listed) {
      const page = await fetch(address);
      const subject = /Email \d/.exec(words)?.[0] ?? "";

      expect(page.status).toBe(200);
      expect(page.headers.get("content-type")).toMatch(/^text\/html/);
      expect(await page.text()).toContain(`<p>The words of ${subject}</p>`);
    }
  });

  it("keeps one email for one key and answers the same id again", async () => {
    const mailbox = await useMailbox();
    const { mail } = mailbox;
    const email = emailWith("Email 1", `key-${recipient}`);
    const first = await mail.send(email);
    const second = await mail.send(email);

    expect(second).toEqual(first);
    expect(subjectsOf(await readList(mailbox))).toEqual(["Email 1"]);
  });

  it("refuses other words under a used key as Resend does, and keeps the first", async () => {
    const mailbox = await useMailbox();
    const { mail } = mailbox;
    const key = `key-${recipient}`;

    await mail.send(emailWith("Email 1", key));

    await expect(mail.send(emailWith("Email 2", key))).rejects.toMatchObject({
      status: 409,
      code: "invalid_idempotent_request",
    });
    expect(subjectsOf(await readList(mailbox))).toEqual(["Email 1"]);
  });

  it("keeps every email that came without a key", async () => {
    const mailbox = await useMailbox();
    const { mail } = mailbox;
    const email = emailWith("Email 1");
    const first = await mail.send(email);
    const second = await mail.send(email);

    expect(second.id).not.toBe(first.id);
    expect(subjectsOf(await readList(mailbox))).toEqual(["Email 1", "Email 1"]);
  });
});
