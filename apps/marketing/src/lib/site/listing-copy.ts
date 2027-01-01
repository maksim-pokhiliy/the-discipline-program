import { type LocaleCode } from "@repo/contracts/cms/locale";
import { type ContactPageData } from "@repo/contracts/cms/pages";

import { type LocalizedText, localizedText } from "./localized-text";

type ListingLabelKey = "freeLabel" | "cardActionLabel" | "modalDismissLabel" | "modalActionLabel";

type ContactCopyKey =
  | "name"
  | "contact"
  | "program"
  | "message"
  | "sendAnotherLabel"
  | "nameRequiredMessage"
  | "messageRequiredMessage";

export type ListingLabels = Readonly<Record<ListingLabelKey, LocalizedText>>;

export type ContactCopy = Readonly<Record<ContactCopyKey, LocalizedText>>;

type StoredListingLabels = Readonly<Partial<Record<ListingLabelKey, string | undefined>>>;

export type ListingFallbacks = Readonly<
  Record<ListingLabelKey, string> & { contact: Readonly<Record<ContactCopyKey, string>> }
>;

export const LISTING_FALLBACKS: ListingFallbacks = {
  freeLabel: "Free",
  cardActionLabel: "Learn More",
  modalDismissLabel: "Close",
  modalActionLabel: "Get started",
  contact: {
    name: "Name",
    contact: "Email or phone",
    program: "Program",
    message: "Message",
    sendAnotherLabel: "Send another",
    nameRequiredMessage: "Name is required",
    messageRequiredMessage: "Message is required",
  },
};

export const resolveListingLabels = (
  stored: StoredListingLabels,
  servedLocale: LocaleCode | null,
): ListingLabels => {
  const read = (key: ListingLabelKey): LocalizedText =>
    localizedText(stored[key], servedLocale, LISTING_FALLBACKS[key]);

  return {
    freeLabel: read("freeLabel"),
    cardActionLabel: read("cardActionLabel"),
    modalDismissLabel: read("modalDismissLabel"),
    modalActionLabel: read("modalActionLabel"),
  };
};

export const resolveContactCopy = (
  form: NonNullable<ContactPageData["form"]>,
  servedLocale: LocaleCode | null,
): ContactCopy => {
  const read = (key: ContactCopyKey, stored: string | undefined): LocalizedText =>
    localizedText(stored, servedLocale, LISTING_FALLBACKS.contact[key]);

  return {
    name: read("name", form.fieldLabels?.name),
    contact: read("contact", form.fieldLabels?.contact),
    program: read("program", form.fieldLabels?.program),
    message: read("message", form.fieldLabels?.message),
    sendAnotherLabel: read("sendAnotherLabel", form.sendAnotherLabel),
    nameRequiredMessage: read("nameRequiredMessage", form.nameRequiredMessage),
    messageRequiredMessage: read("messageRequiredMessage", form.messageRequiredMessage),
  };
};
