import { fireEvent } from "@testing-library/react";

type FormValues = { email?: string; passwords?: readonly string[] };

const inputsOf = (page: HTMLElement, type: string): Element[] =>
  Array.from(page.querySelectorAll(`input[type=${type}]:not([disabled])`));

const type = (inputs: Element[], values: readonly string[]): void => {
  if (inputs.length !== values.length) {
    throw new Error(`The page has ${inputs.length} fields for ${values.length} values`);
  }

  inputs.forEach((input, index) => fireEvent.change(input, { target: { value: values[index] } }));
};

export const submitForm = (page: HTMLElement, { email, passwords }: FormValues): void => {
  if (email !== undefined) {
    type(inputsOf(page, "email"), [email]);
  }

  if (passwords !== undefined) {
    type(inputsOf(page, "password"), passwords);
  }

  const button = page.querySelector("button[type=submit]");

  if (button === null) {
    throw new Error("The page has no button that sends its form");
  }

  fireEvent.click(button);
};
