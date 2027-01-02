"use client";

import { MenuItem, TextField } from "@mui/material";
import { type UseFormRegisterReturn } from "react-hook-form";

import { type LocaleCode } from "@repo/contracts/cms/locale";
import { type ContactPageData } from "@repo/contracts/cms/pages";

import { type LocalizedText, SiteText, useSite } from "@app/lib/site";

type ProgramFieldProps = {
  field: UseFormRegisterReturn;
  label: LocalizedText;
  options: ContactPageData["programOptions"];
  within: LocaleCode;
  disabled: boolean;
};

export const ProgramField = ({ field, label, options, within, disabled }: ProgramFieldProps) => {
  const { langAttribute } = useSite();

  return (
    <TextField
      select
      label={<SiteText word={label} within={within} />}
      fullWidth
      disabled={disabled}
      defaultValue=""
      {...field}
    >
      {options.map((option) => (
        <MenuItem key={option.slug} value={option.slug} lang={langAttribute(option.servedLocale)}>
          <SiteText word={{ text: option.title, locale: option.servedLocale }} within={within} />
        </MenuItem>
      ))}
    </TextField>
  );
};
