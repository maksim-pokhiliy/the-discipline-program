import { type ReactElement } from "react";

import { Alert, type AlertColor, Container } from "@mui/material";
import { useSearchParams } from "next/navigation";

import {
  LOCALE_PREVIEW_PROBLEM_PARAM,
  type LocalePreviewProblem,
  localePreviewProblemSchema,
} from "@repo/contracts/cms/locale";

const NOTICES: Record<LocalePreviewProblem, { severity: AlertColor; text: string }> = {
  "not-set-up": {
    severity: "warning",
    text: "The preview is not set up yet: the admin and the site need the same shared secret (docs/DEPLOY.md).",
  },
  gone: {
    severity: "warning",
    text: "This language no longer exists, so there is nothing to preview.",
  },
  failed: {
    severity: "error",
    text: "The preview did not open. Try again in a minute.",
  },
};

export const LanguagePreviewNotice = (): ReactElement | null => {
  const problem = localePreviewProblemSchema.safeParse(
    useSearchParams().get(LOCALE_PREVIEW_PROBLEM_PARAM),
  );

  if (!problem.success) {
    return null;
  }

  const { severity, text } = NOTICES[problem.data];

  return (
    <Container maxWidth="xl" sx={{ pt: 4, pb: 2 }}>
      <Alert severity={severity}>{text}</Alert>
    </Container>
  );
};
