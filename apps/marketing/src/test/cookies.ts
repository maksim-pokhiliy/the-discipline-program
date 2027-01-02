type StoredCookie = { name: string; value: string };
type CookieJar = {
  get: (name: string) => StoredCookie | undefined;
  getAll: () => StoredCookie[];
  has: (name: string) => boolean;
  toString: () => string;
};
type NextHeadersMock = { cookies: () => Promise<CookieJar>; headers: () => Promise<Headers> };

const stored = new Map<string, string>();

const storedCookies = (): StoredCookie[] => [...stored].map(([name, value]) => ({ name, value }));

const jar: CookieJar = {
  get: (name) => storedCookies().find((cookie) => cookie.name === name),
  getAll: storedCookies,
  has: (name) => stored.has(name),
  toString: () =>
    storedCookies()
      .map(({ name, value }) => `${name}=${encodeURIComponent(value)}`)
      .join("; "),
};

export const setCookie = (name: string, value: string): void => {
  stored.set(name, value);
};

export const clearCookies = (): void => {
  stored.clear();
};

export const buildNextHeadersMock = (): NextHeadersMock => ({
  cookies: async () => jar,
  headers: async () => new Headers(),
});
