"use client";

import { createContext, type ReactNode, useContext, useEffect, useState } from "react";

import { Toaster } from "@repo/ui";

export type ToastRegionProps = {
  children: ReactNode;
};

type NameRegion = (label: string | null) => void;

const ToastRegionContext = createContext<NameRegion | null>(null);

export const useToastRegionLabel = (label: string): void => {
  const nameRegion = useContext(ToastRegionContext);

  useEffect(() => {
    nameRegion?.(label);

    return () => nameRegion?.(null);
  }, [label, nameRegion]);
};

export const ToastRegion = ({ children }: ToastRegionProps) => {
  const [label, setLabel] = useState<string | null>(null);

  return (
    <ToastRegionContext value={setLabel}>
      {children}

      <Toaster position="top-right" {...(label !== null && { regionLabel: label })} />
    </ToastRegionContext>
  );
};
