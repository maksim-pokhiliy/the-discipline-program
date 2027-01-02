"use client";

import { Stack, Typography } from "@mui/material";
import { type UseFormReturn, useWatch } from "react-hook-form";

import { CONTACT_CONSTANTS, type CreateLeadSubmissionRequest } from "@repo/contracts/cms/contact";
import { type ServedProduct } from "@repo/contracts/cms/product";

import { messageCounter } from "@app/lib/forms";
import { SiteText, useSite } from "@app/lib/site";

import { FormError } from "./form-error";
import { FormSubmitButton } from "./form-submit-button";
import { FormTextField } from "./form-text-field";

type LeadFormProps = {
  form: UseFormReturn<CreateLeadSubmissionRequest>;
  product: ServedProduct;
  isPending: boolean;
  hasFailed: boolean;
  onSubmit: (data: CreateLeadSubmissionRequest) => void;
};

export const LeadForm = ({ form, product, isPending, hasFailed, onSubmit }: LeadFormProps) => {
  const site = useSite();
  const { locale, words } = site.chrome.leadForm;
  const { control, register, handleSubmit, formState } = form;
  const { errors, isValid } = formState;
  const shared = { within: locale, disabled: isPending };
  const message = useWatch({ control, name: "message" }) ?? "";

  return (
    <Stack component="form" onSubmit={handleSubmit(onSubmit)} spacing={3}>
      {hasFailed && (
        <FormError>
          <SiteText word={words.errorMessage} within={locale} />
        </FormError>
      )}

      <Typography variant="h5" color="text.secondary">
        <SiteText word={words.productPrefix} within={locale} />{" "}
        <SiteText word={{ text: product.title, locale: product.servedLocale }} within={locale} />
      </Typography>

      <FormTextField
        field={register("name")}
        maxLength={CONTACT_CONSTANTS.MAX_NAME_LENGTH}
        label={words.nameLabel}
        {...shared}
      />

      <FormTextField
        field={register("contact")}
        maxLength={CONTACT_CONSTANTS.MAX_CONTACT_LENGTH}
        label={words.contactLabel}
        error={errors.contact && words.contactRequiredMessage}
        required
        {...shared}
      />

      <FormTextField
        field={register("message")}
        maxLength={CONTACT_CONSTANTS.MAX_MESSAGE_LENGTH}
        label={words.messageLabel}
        hint={messageCounter(message.length, site.locale)}
        multiline
        {...shared}
      />

      <FormSubmitButton
        label={<SiteText word={words.submitLabel} within={locale} />}
        sendingLabel={<SiteText word={words.sendingLabel} within={locale} />}
        isValid={isValid}
        isPending={isPending}
      />
    </Stack>
  );
};
