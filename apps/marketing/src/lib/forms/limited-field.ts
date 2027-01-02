import { type UseFormRegisterReturn } from "react-hook-form";

const SPLIT_PAIR_AT_END = /[\uD800-\uDBFF]$/;

const cut = (text: string, maxLength: number): string =>
  text.length > maxLength ? text.slice(0, maxLength).replace(SPLIT_PAIR_AT_END, "") : text;

export const limitedField = <TName extends string>(
  field: UseFormRegisterReturn<TName>,
  maxLength: number,
): UseFormRegisterReturn<TName> => ({
  ...field,
  onChange: (event) => {
    const target: unknown = event.target;

    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      const kept = cut(target.value, maxLength);

      if (kept !== target.value) {
        target.value = kept;
      }
    }

    return field.onChange(event);
  },
});
