"use client";

import { useEffect } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";

import {
  type CreateLeadSubmissionRequest,
  createLeadSubmissionSchema,
} from "@repo/contracts/cms/contact";
import { type ServedProduct } from "@repo/contracts/cms/product";
import { BaseModal } from "@repo/ui";

import { useSubmitLead } from "@app/lib/hooks";
import { type LocalizedText, SiteText, useSite } from "@app/lib/site";

import { FormSuccess } from "./form-success";
import { LeadForm } from "./lead-form";

type LeadFormModalProps = {
  product: ServedProduct | null;
  dismissLabel: LocalizedText;
  open: boolean;
  onClose: () => void;
};

export const LeadFormModal = ({ product, dismissLabel, open, onClose }: LeadFormModalProps) => {
  const { chrome, langAttribute } = useSite();
  const { locale, words } = chrome.leadForm;
  const form = useForm<CreateLeadSubmissionRequest>({
    resolver: zodResolver(createLeadSubmissionSchema),
    defaultValues: { name: "", contact: "", program: product?.slug ?? "", message: "" },
    mode: "onTouched",
  });
  const { setValue, reset: resetForm } = form;

  const { mutate, isPending, isSuccess, isError, reset: resetMutation } = useSubmitLead();

  const productSlug = product?.slug;

  useEffect(() => {
    if (productSlug === undefined) {
      return;
    }

    setValue("program", productSlug);
  }, [productSlug, setValue]);

  if (!product) {
    return null;
  }

  const onSubmit = (data: CreateLeadSubmissionRequest) => {
    mutate(data, {
      onSuccess: () => resetForm({ name: "", contact: "", program: product.slug, message: "" }),
    });
  };

  return (
    <BaseModal
      open={open}
      onClose={onClose}
      title={<SiteText word={words.title} within={locale} />}
      closeLabel={dismissLabel.text}
      lang={langAttribute(locale)}
    >
      {isSuccess ? (
        <FormSuccess
          title={<SiteText word={words.successTitle} within={locale} />}
          message={<SiteText word={words.successMessage} within={locale} />}
          sendAnotherLabel={<SiteText word={words.sendAnotherLabel} within={locale} />}
          onSendAnother={resetMutation}
        />
      ) : (
        <LeadForm
          form={form}
          product={product}
          isPending={isPending}
          hasFailed={isError}
          onSubmit={onSubmit}
        />
      )}
    </BaseModal>
  );
};
