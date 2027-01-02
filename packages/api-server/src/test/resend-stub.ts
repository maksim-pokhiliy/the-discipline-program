import { z } from "zod";

import {
  htmlReply,
  jsonReply,
  type LocalServer,
  startFromCommandLine,
  startLocalServer,
  type StubReply,
  type StubRequest,
} from "./local-ports";

export type ResendStub = LocalServer;

const DEFAULT_PORT = 4715;
const SEND_PATH = "/emails";
const LIST_PATH = "/";
const EMAIL_PATH = "/inbox/";
const NEXT_EMAIL_PATH = "/stub/next-email";
const KEY_HEADER = "idempotency-key";
const BAD_REQUEST = 400;
const NOT_FOUND = 404;
const CONFLICT = 409;
const UNPROCESSABLE = 422;
const ERROR_STATUS_CEILING = 599;

const HTML_ENTITIES = [
  ["&", "&amp;"],
  ["<", "&lt;"],
  [">", "&gt;"],
] as const;

const emailSchema = z.object({
  from: z.string().min(1),
  to: z.union([z.string().min(1), z.array(z.string().min(1)).nonempty()]),
  subject: z.string().min(1),
  html: z.string(),
});

const nextEmailSchema = z.object({
  status: z.number().int().min(BAD_REQUEST).max(ERROR_STATUS_CEILING),
});

type KeptEmail = z.infer<typeof emailSchema> & {
  id: string;
  key: string | null;
  payload: string;
};

type Mailbox = { kept: KeptEmail[]; nextStatus: number | null };

const refusal = (statusCode: number, name: string, message: string): StubReply =>
  jsonReply({ statusCode, name, message }, statusCode);

const escapeHtml = (text: string): string =>
  HTML_ENTITIES.reduce((escaped, [sign, entity]) => escaped.replaceAll(sign, entity), text);

const readEmail = (payload: string): z.infer<typeof emailSchema> | null => {
  try {
    return emailSchema.parse(JSON.parse(payload));
  } catch {
    return null;
  }
};

const chooseNextEmail = (mailbox: Mailbox, { body }: StubRequest): StubReply => {
  try {
    const chosen = nextEmailSchema.parse(JSON.parse(body));

    mailbox.nextStatus = chosen.status;

    return jsonReply(chosen);
  } catch {
    return refusal(BAD_REQUEST, "validation_error", "the local mailbox cannot read this status");
  }
};

const takeEmail = (mailbox: Mailbox, { headers, body: payload }: StubRequest): StubReply => {
  const { kept, nextStatus } = mailbox;

  if (nextStatus !== null) {
    mailbox.nextStatus = null;

    return refusal(nextStatus, "application_error", "the status chosen for this email");
  }

  const key = headers[KEY_HEADER]?.toString() ?? null;
  const known = key === null ? undefined : kept.find((email) => email.key === key);

  if (known !== undefined) {
    return known.payload === payload
      ? jsonReply({ id: known.id })
      : refusal(CONFLICT, "invalid_idempotent_request", "this key was used for another email");
  }

  const email = readEmail(payload);

  if (email === null) {
    return refusal(UNPROCESSABLE, "validation_error", "the local mailbox cannot read this email");
  }

  const id = crypto.randomUUID();

  kept.unshift({ ...email, id, key, payload });

  return jsonReply({ id });
};

const listEmails = (kept: KeptEmail[]): StubReply =>
  htmlReply(
    [
      "<!doctype html><title>Local mailbox</title><h1>Local mailbox</h1>",
      ...kept.map(
        ({ id, to, subject }) =>
          `<p><a href="${EMAIL_PATH}${id}">${escapeHtml(`${[to].flat().join(", ")}: ${subject}`)}</a></p>`,
      ),
    ].join("\n"),
  );

const replyTo = async (mailbox: Mailbox, request: StubRequest): Promise<StubReply> => {
  const { pathname } = request.url;

  if (request.method === "POST" && pathname === SEND_PATH) {
    return takeEmail(mailbox, request);
  }

  if (request.method === "POST" && pathname === NEXT_EMAIL_PATH) {
    return chooseNextEmail(mailbox, request);
  }

  if (request.method === "GET" && pathname === LIST_PATH) {
    return listEmails(mailbox.kept);
  }

  const shown = mailbox.kept.find(({ id }) => pathname === `${EMAIL_PATH}${id}`);

  return request.method === "GET" && shown !== undefined
    ? htmlReply(shown.html)
    : refusal(NOT_FOUND, "not_found", "the local mailbox has no such address");
};

export const startResendStub = async ({ port }: { port: number }): Promise<ResendStub> => {
  const mailbox: Mailbox = { kept: [], nextStatus: null };

  return startLocalServer({
    name: "the local mailbox",
    port,
    replyTo: (request) => replyTo(mailbox, request),
  });
};

startFromCommandLine({
  moduleUrl: import.meta.url,
  defaultPort: DEFAULT_PORT,
  start: async (port) => {
    const { url } = await startResendStub({ port });

    return [
      `the local mailbox listens: RESEND_BASE_URL=${url}`,
      `the emails are listed at ${url}`,
      `the answer to the next email is chosen by: POST ${url}/stub/next-email`,
    ];
  },
});
