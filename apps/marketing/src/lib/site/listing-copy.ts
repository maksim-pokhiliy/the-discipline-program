import { type LocalizedText } from "./localized-text";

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
