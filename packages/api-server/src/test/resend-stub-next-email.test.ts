import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { findFreePort } from "./local-ports";
import { type ResendStub, startResendStub } from "./resend-stub";

let stub: ResendStub;

beforeEach(async () => {
  stub = await startResendStub({ port: await findFreePort() });
});

afterEach(async () => {
  await stub.stop();
});

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(new URL(path, stub.url), {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const chooseStatus = (body: unknown) => post("/stub/next-email", body);

const sendEmail = async (subject: string): Promise<number> => {
  const { status } = await post(
    "/emails",
    {
      from: "noreply@example.test",
      to: "buyer@orders.test",
      subject,
      html: `<p>The words of ${subject}</p>`,
    },
    { "idempotency-key": `key of ${subject}` },
  );

  return status;
};

const readSubjects = async (): Promise<string[]> => {
  const list = await (await fetch(new URL("/", stub.url))).text();

  return [...list.matchAll(/buyer@orders\.test: (Email \d)/g)].map(([, subject = ""]) => subject);
};

describe("the status chosen for the next email", () => {
  it.each([400, 429, 503, 599])(
    "%i answers one email, which is not kept, and the same email goes through after it",
    async (status) => {
      expect((await chooseStatus({ status })).status).toBe(200);

      expect(await sendEmail("Email 1")).toBe(status);
      expect(await readSubjects()).toEqual([]);

      expect(await sendEmail("Email 1")).toBe(200);
      expect(await sendEmail("Email 2")).toBe(200);
      expect(await readSubjects()).toEqual(["Email 2", "Email 1"]);
    },
  );

  it.each([
    ["a status under 400", { status: 399 }],
    ["a status over 599", { status: 600 }],
    ["a status that is no number", { status: "a lot" }],
    ["no status", {}],
    ["no JSON", "a lot"],
  ])("is refused with 400 when the body does not fit: %s", async (_name, body) => {
    expect((await chooseStatus(body)).status).toBe(400);
    expect(await sendEmail("Email 1")).toBe(200);
  });
});
