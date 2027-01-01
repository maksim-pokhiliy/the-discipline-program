"use client";

import { useState } from "react";

import { type ServedProduct } from "@repo/contracts/cms/product";

import { type LocalizedText } from "@app/lib/site";

import { LeadFormDialog } from "./lead-form-dialog";

type LeadFormModalProps = {
  product: ServedProduct | null;
  dismissLabel: LocalizedText;
  open: boolean;
  onClose: () => void;
};

export const LeadFormModal = ({ product, ...dialog }: LeadFormModalProps) => {
  const [latestProduct, setLatestProduct] = useState(product);

  if (product !== null && product !== latestProduct) {
    setLatestProduct(product);
  }

  return (
    latestProduct && (
      <LeadFormDialog
        key={latestProduct.slug}
        {...dialog}
        product={latestProduct}
        open={dialog.open && product !== null}
      />
    )
  );
};
