import { Link, Stack } from "@mui/material";

import type { LanguageLink } from "../../words/words.types";

type LanguageSwitchProps = {
  label: string;
  languages: LanguageLink[];
};

export const LanguageSwitch = ({ label, languages }: LanguageSwitchProps) => (
  <Stack
    component="nav"
    aria-label={label}
    direction="row"
    justifyContent="center"
    columnGap={3}
    flexWrap="wrap"
  >
    {languages.map(({ code, name, href }) => (
      <Link
        key={code}
        href={href}
        lang={code}
        hrefLang={code}
        variant="body2"
        color="text.secondary"
        sx={{
          display: "inline-flex",
          alignItems: "center",
          minHeight: (theme) => theme.spacing(3),
        }}
      >
        {name}
      </Link>
    ))}
  </Stack>
);
