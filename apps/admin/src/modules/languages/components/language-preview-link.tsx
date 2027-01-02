import { type ReactElement } from "react";

import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import { Link } from "@mui/material";

import { type AdminLocaleListItem } from "@repo/contracts/cms/locale";

import { languagePreviewPath } from "../constants";

const ICON_SIZE_PX = 16;

type LanguagePreviewLinkProps = { language: AdminLocaleListItem };

export const LanguagePreviewLink = ({
  language,
}: LanguagePreviewLinkProps): ReactElement | null => {
  if (language.isDefault || language.isEnabled) {
    return null;
  }

  return (
    <Link
      href={languagePreviewPath(language.code)}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`Preview ${language.name} on the site, opens in a new tab`}
      sx={{ display: "inline-flex", alignItems: "center", gap: 0.5 }}
    >
      Preview
      <OpenInNewIcon sx={(theme) => ({ fontSize: theme.typography.pxToRem(ICON_SIZE_PX) })} />
    </Link>
  );
};
