import { useSyncExternalStore } from "react";

export const TEST_SITE_URL = "https://site.test";

type BaseEnvMock = { baseEnv: Record<string, string> };

export const buildBaseEnvMock = (): BaseEnvMock => ({
  baseEnv: {
    NEXT_PUBLIC_APP_URL: TEST_SITE_URL,
    NEXT_PUBLIC_MARKETING_URL: TEST_SITE_URL,
    REVALIDATE_SECRET: "test-revalidation-secret",
  },
});

type MockRouter = { push: (url: string) => void; replace: (url: string) => void };
type NextNavigationMock = {
  useRouter: () => MockRouter;
  usePathname: () => string;
  useSearchParams: () => URLSearchParams;
};
type MockNavigation = { pathname: string; searchParams: URLSearchParams };

let navigation: MockNavigation = { pathname: "/", searchParams: new URLSearchParams() };
const visited: string[] = [];
const listeners = new Set<() => void>();

const parseAddress = (address: string): MockNavigation => {
  const { pathname, searchParams } = new URL(address, TEST_SITE_URL);

  return { pathname, searchParams };
};

const visit = (address: string): void => {
  visited.push(address);
  navigation = parseAddress(address);
  listeners.forEach((notify) => notify());
};

const router: MockRouter = { push: visit, replace: visit };

const subscribe = (notify: () => void): (() => void) => {
  listeners.add(notify);

  return () => listeners.delete(notify);
};

const readPathname = (): string => navigation.pathname;
const readSearchParams = (): URLSearchParams => navigation.searchParams;

export const setMockAddress = (address: string): void => {
  navigation = parseAddress(address);
  visited.length = 0;
};

export const readVisitedAddresses = (): string[] => [...visited];

export const buildNextNavigationMock = (): NextNavigationMock => ({
  useRouter: () => router,
  usePathname: () => useSyncExternalStore(subscribe, readPathname, readPathname),
  useSearchParams: () => useSyncExternalStore(subscribe, readSearchParams, readSearchParams),
});
