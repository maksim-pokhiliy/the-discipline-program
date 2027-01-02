"use client";

import { type RefObject, useEffect, useRef } from "react";

import { STRIP_HEIGHT_VARIABLE } from "./preview.constants";

export const useStripHeight = (): RefObject<HTMLElement | null> => {
  const stripRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const strip = stripRef.current;

    if (strip === null) {
      return undefined;
    }

    const { style } = document.documentElement;
    const observer = new ResizeObserver(() =>
      style.setProperty(STRIP_HEIGHT_VARIABLE, `${strip.getBoundingClientRect().height}px`),
    );

    observer.observe(strip);

    return () => {
      observer.disconnect();
      style.removeProperty(STRIP_HEIGHT_VARIABLE);
    };
  }, []);

  return stripRef;
};
