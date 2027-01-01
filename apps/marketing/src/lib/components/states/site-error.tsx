"use client";

import { type ReactNode } from "react";

export type SiteErrorProps = {
  error: Error & { digest?: string };
  reset: () => void;
};

export const SiteError = (_props: SiteErrorProps): ReactNode => null;
