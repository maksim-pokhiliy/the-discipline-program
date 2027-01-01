import { type Metadata } from "next";

export const notFoundMetadata = (_title: string): Metadata => {
  throw new Error("notFoundMetadata is not implemented");
};
