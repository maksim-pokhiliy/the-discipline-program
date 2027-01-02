const PAGE_DESTINATION = "document";

export const isPageLoad = ({ headers }: Request): boolean =>
  (headers.get("sec-fetch-dest") ?? PAGE_DESTINATION) === PAGE_DESTINATION &&
  !headers.get("sec-purpose")?.includes("prefetch");
