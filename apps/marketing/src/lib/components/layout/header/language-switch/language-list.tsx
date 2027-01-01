"use client";

import CheckIcon from "@mui/icons-material/Check";
import { Box, type SxProps, type Theme, Typography } from "@mui/material";
import { usePathname, useSearchParams } from "next/navigation";

import { languageHref, useSite } from "@app/lib/site";

import {
  LANGUAGE_LIST_MIN_WIDTH_SPACING,
  LANGUAGE_LIST_RESERVED_HEIGHT_SPACING,
} from "../header.constants";

const listSx: SxProps<Theme> = (theme) => ({
  position: "absolute",
  top: "100%",
  right: 0,
  minWidth: theme.spacing(LANGUAGE_LIST_MIN_WIDTH_SPACING),
  maxHeight: `calc(100dvh - ${theme.spacing(LANGUAGE_LIST_RESERVED_HEIGHT_SPACING)})`,
  overflowY: "auto",
  overscrollBehavior: "contain",
  m: 0,
  mt: 1,
  p: 0.5,
  listStyle: "none",
  bgcolor: "background.paper",
  border: 1,
  borderColor: "divider",
  borderRadius: 1,
  "& > li + li": { mt: 0.5 },
});

const rowSx: SxProps<Theme> = (theme) => ({
  display: "flex",
  alignItems: "center",
  gap: 1.5,
  minHeight: theme.spacing(5),
  py: 1,
  pl: 1.5,
  pr: 2,
  borderRadius: 1,
  color: "text.secondary",
  overflowWrap: "anywhere",
  textDecoration: "none",
  "&:hover": { bgcolor: "action.hover", color: "text.primary" },
});

const currentRowSx: SxProps<Theme> = { color: "primary.main", fontWeight: 500 };

const checkSlotSx: SxProps<Theme> = (theme) => ({
  display: "flex",
  flexShrink: 0,
  width: theme.spacing(2.5),
});

type LanguageListProps = {
  id: string;
  open: boolean;
  onChoose: () => void;
};

export const LanguageList = ({ id, open, onChoose }: LanguageListProps) => {
  const { locale, languages } = useSite();
  const pathname = usePathname();
  const search = useSearchParams().toString();

  return (
    <Box component="ul" id={id} hidden={!open} sx={listSx}>
      {languages.map(({ code, name }) => {
        const isCurrent = code === locale;

        return (
          <li key={code}>
            <Typography
              component="a"
              variant="body1"
              href={languageHref({ pathname, search, from: locale, to: code })}
              lang={code}
              hrefLang={code}
              aria-current={isCurrent ? "true" : undefined}
              onClick={onChoose}
              sx={[rowSx, isCurrent && currentRowSx]}
            >
              <Box component="span" sx={checkSlotSx}>
                {isCurrent && <CheckIcon color="primary" fontSize="small" />}
              </Box>

              {name}
            </Typography>
          </li>
        );
      })}
    </Box>
  );
};
