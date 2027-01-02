"use client";

import { useCallback, useRef } from "react";

import { useMutation } from "@tanstack/react-query";

export type Submission<TData> = {
  submit: (data: TData, onSuccess?: () => void) => void;
  reset: () => void;
  isPending: boolean;
  isSuccess: boolean;
  isError: boolean;
};

export const useSubmission = <TData>(
  request: (data: TData) => Promise<unknown>,
): Submission<TData> => {
  const isOnItsWay = useRef(false);

  const { mutate, reset, isPending, isSuccess, isError } = useMutation({
    mutationFn: request,
    onSettled: () => {
      isOnItsWay.current = false;
    },
  });

  const submit = useCallback(
    (data: TData, onSuccess?: () => void) => {
      if (isOnItsWay.current) {
        return;
      }

      isOnItsWay.current = true;
      mutate(data, { onSuccess: () => onSuccess?.() });
    },
    [mutate],
  );

  return { submit, reset, isPending, isSuccess, isError };
};
