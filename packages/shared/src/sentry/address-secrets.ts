const TOKEN_IN_PATH = /((?:invite|password-reset|reset-password)(?:\/|%2F))[\w-]{32,}/gi;
const SECRET_IN_QUERY = /((?:^|[?&])(?:secret|proof)=)[^&#\s"']+/gi;
const TOKEN_MASK = "$1[token]";
const SECRET_MASK = "$1[secret]";
const SDK_OWN_KEY = "sdkProcessingMetadata";

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

export const maskAddress = (text: string): string =>
  text.replace(TOKEN_IN_PATH, TOKEN_MASK).replace(SECRET_IN_QUERY, SECRET_MASK);

export const hasTokenInPath = (path: string): boolean => maskAddress(path) !== path;

const maskWithin = (node: object, seen: WeakSet<object>): void => {
  if (seen.has(node)) {
    return;
  }

  seen.add(node);

  for (const [key, value] of Object.entries(node)) {
    if (key === SDK_OWN_KEY) {
      continue;
    }

    if (typeof value === "string") {
      Reflect.set(node, key, maskAddress(value));
    } else if (isObject(value)) {
      maskWithin(value, seen);
    }
  }
};

export const withoutAddressSecrets = <Payload extends object>(payload: Payload): Payload => {
  maskWithin(payload, new WeakSet());

  return payload;
};
