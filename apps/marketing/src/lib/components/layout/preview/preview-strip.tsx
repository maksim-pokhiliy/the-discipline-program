"use client";

import { type ReactNode } from "react";

import { type LocaleCode } from "@repo/contracts/cms/locale";

export type PreviewStripProps = {
  language: string;
  locale: LocaleCode;
};

export const PreviewStrip = (_props: PreviewStripProps): ReactNode => null;
