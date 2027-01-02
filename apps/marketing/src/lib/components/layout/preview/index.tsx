"use client";

import { type ReactNode } from "react";

import { type LocaleCode } from "@repo/contracts/cms/locale";

export type PreviewFrameProps = {
  language: string;
  locale: LocaleCode;
  children: ReactNode;
};

export const PreviewFrame = (_props: PreviewFrameProps): ReactNode => null;
