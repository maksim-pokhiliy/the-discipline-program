import { act, screen } from "@testing-library/react";

import { clickButton, typeInto } from "./interactions";

const SETTLE_MS = 50;

export const emailField = (): HTMLElement => screen.getByLabelText("Email");

export const typeEmail = (address: string): void => typeInto("Email", address);

export const save = async (): Promise<void> => {
  await act(async () => {
    clickButton("Save Changes");
  });
};

export const settle = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, SETTLE_MS);
    });
  });
};
