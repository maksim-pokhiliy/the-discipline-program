import type { EmailDelivery } from "../../infrastructure/email/email-delivery";

const NOT_CONFIGURED = "NOT_CONFIGURED";
const CLIENT_ERROR = 400;
const SERVER_ERROR = 500;
const STATUSES_OF_SENDER_REFUSAL: ReadonlySet<number> = new Set([401, 403, 429]);
const KEY_MALFORMED = "HTTP_400:invalid_api_key";
const SENT_BEFORE = "HTTP_409:invalid_idempotent_request";
const ON_ITS_WAY = "HTTP_409:concurrent_idempotent_requests";

type NotSentKind = "NOT_CONFIGURED" | "SENDER_REFUSED" | "EMAIL_REFUSED" | "ON_ITS_WAY" | "SILENT";

export type Reply = { kind: "SENT" } | { kind: NotSentKind; failureCode: string };

export const readReply = (delivery: EmailDelivery): Reply => {
  if (delivery.kind !== "FAILED") {
    return delivery.kind === "SENT"
      ? { kind: "SENT" }
      : { kind: "NOT_CONFIGURED", failureCode: NOT_CONFIGURED };
  }

  const { status, code } = delivery;

  if (status === null) {
    return { kind: "SILENT", failureCode: code };
  }

  const failureCode = `HTTP_${status}:${code}`;

  if (failureCode === SENT_BEFORE) {
    return { kind: "SENT" };
  }

  if (failureCode === ON_ITS_WAY) {
    return { kind: "ON_ITS_WAY", failureCode };
  }

  if (STATUSES_OF_SENDER_REFUSAL.has(status) || failureCode === KEY_MALFORMED) {
    return { kind: "SENDER_REFUSED", failureCode };
  }

  const isRefusal = status >= CLIENT_ERROR && status < SERVER_ERROR;

  return { kind: isRefusal ? "EMAIL_REFUSED" : "SILENT", failureCode };
};
