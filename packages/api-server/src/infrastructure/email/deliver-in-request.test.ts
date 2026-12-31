import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { type AllLogged, watchAllLogged } from "../../test/all-logged";
import { mail, MAIL_FROM, MAIL_REPLY_TO, REFUSED } from "../../test/scripted-mail";

import { deliverInRequest } from "./index";

vi.mock("@repo/email", async (importOriginal) => {
  const { mailOver } = await import("../../test/scripted-mail");

  return mailOver(await importOriginal());
});
vi.mock("@repo/env/email", async () => (await import("../../test/scripted-mail")).mailEnv);

const NOT_AWAITED = { kind: "FAILED", status: null, code: "not_awaited" };
const LETTER = {
  to: { email: "person@example.com" },
  email: { subject: "A subject", html: "<p>A letter</p>", text: "A letter" },
  idempotencyKey: "address:person:7",
};

let logged: AllLogged;

beforeEach(() => {
  logged = watchAllLogged();
  mail.reset();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("deliverInRequest", () => {
  it("gives the letter to the mail as it is, with its key, and says SENT", async () => {
    expect(await deliverInRequest(LETTER)).toEqual({ kind: "SENT" });
    expect(mail.takeOne()).toMatchObject({
      ...LETTER.email,
      to: LETTER.to,
      from: { email: MAIL_FROM },
      answersTo: MAIL_REPLY_TO,
      idempotencyKey: LETTER.idempotencyKey,
    });
  });

  it.each<[name: string, delivery: unknown, cause: () => void]>([
    [
      "a refusal of Resend",
      { kind: "FAILED", status: 422, code: "validation_error" },
      () => mail.answerWith(REFUSED),
    ],
    [
      "a broken connection",
      { kind: "FAILED", status: null, code: "unexpected_error" },
      () => mail.answerWith({ thrown: new Error("socket hang up") }),
    ],
    ["no configuration", { kind: "NOT_CONFIGURED" }, () => mail.takeConfigurationAway()],
  ])("gives what came back within the bound: %s", async (_name, delivery, cause) => {
    cause();

    expect(await deliverInRequest(LETTER)).toEqual(delivery);
    expect(logged.text()).toBe("");
  });

  it("stops waiting after three seconds", async () => {
    mail.answerWith("SILENCE");

    const answers: unknown[] = [];
    const delivering = deliverInRequest(LETTER).then((delivery) => answers.push(delivery));

    await mail.untilHeard(delivering);
    await vi.advanceTimersByTimeAsync(2_999);

    const early = [...answers];

    await vi.advanceTimersByTimeAsync(1);
    await delivering;

    expect(answers).toEqual([NOT_AWAITED]);
    expect(early).toEqual([]);
    expect(logged.text()).toBe("");
  });

  it.each<[name: string, end: () => void]>([
    ["a success", () => mail.acceptLate()],
    ["a failure", () => mail.failLate(new Error("the socket broke late"))],
  ])("does not mind what comes after that: %s", async (_name, end) => {
    mail.answerWith("SILENCE");

    const delivering = deliverInRequest(LETTER);

    await mail.untilHeard(delivering);
    await vi.advanceTimersByTimeAsync(3_000);

    expect(await delivering).toEqual(NOT_AWAITED);

    end();
    await vi.advanceTimersByTimeAsync(0);
    await new Promise((resolve) => setImmediate(resolve));

    expect(await delivering).toEqual(NOT_AWAITED);
    expect(logged.text()).toBe("");
  });

  it.each<[name: string, prepare: () => void]>([
    ["a success", () => undefined],
    ["a refusal", () => mail.answerWith(REFUSED)],
    ["no configuration", () => mail.takeConfigurationAway()],
  ])("leaves no timer behind after %s", async (_name, prepare) => {
    prepare();
    await deliverInRequest(LETTER);

    expect(vi.getTimerCount()).toBe(0);
  });
});
