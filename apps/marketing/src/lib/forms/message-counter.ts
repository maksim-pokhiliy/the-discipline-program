import { CONTACT_CONSTANTS } from "@repo/contracts/cms/contact";
import { type LocaleCode } from "@repo/contracts/cms/locale";

const COUNTER_MIN_LENGTH = 1800;

export const messageCounter = (length: number, locale: LocaleCode): string | undefined => {
  if (length < COUNTER_MIN_LENGTH) {
    return undefined;
  }

  const format = new Intl.NumberFormat(locale);

  return `${format.format(length)} / ${format.format(CONTACT_CONSTANTS.MAX_MESSAGE_LENGTH)}`;
};
