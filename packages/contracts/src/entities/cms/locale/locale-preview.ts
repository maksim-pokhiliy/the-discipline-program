import { z } from "zod";

const LOCALE_PREVIEW_ENTRY_PATH = "/api/preview";

export const LOCALE_PREVIEW_ENTRY_PURPOSE = "locale-preview-entry";
export const LOCALE_PREVIEW_PROOF_PARAM = "proof";
export const LOCALE_PREVIEW_PROBLEM_PARAM = "preview";

export const localePreviewProblemSchema = z.enum(["not-set-up", "gone", "failed"]);

export type LocalePreviewProblem = z.infer<typeof localePreviewProblemSchema>;

export const localePreviewEntryPath = (proof: string): string =>
  `${LOCALE_PREVIEW_ENTRY_PATH}?${LOCALE_PREVIEW_PROOF_PARAM}=${encodeURIComponent(proof)}`;
