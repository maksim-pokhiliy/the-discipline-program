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

const withOpened = (opened: readonly ServedProduct[], product: ServedProduct): ServedProduct[] => [
  ...opened.filter(({ slug }) => slug !== product.slug),
  product,
];

export const LeadFormModal = ({ product, open, ...dialog }: LeadFormModalProps) => {
  const [opened, setOpened] = useState<readonly ServedProduct[]>(product ? [product] : []);

  if (product !== null && !opened.includes(product)) {
    setOpened(withOpened(opened, product));
  }

  return opened.map((program) => (
    <LeadFormDialog
      key={program.slug}
      {...dialog}
      product={program}
      open={open && program.slug === product?.slug}
    />
  ));
};
