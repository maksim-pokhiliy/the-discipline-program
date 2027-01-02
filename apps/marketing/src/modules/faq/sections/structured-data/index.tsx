import { type FaqPageData } from "@repo/contracts/cms/pages";

import { StructuredData } from "@app/lib/components/seo";

type FaqStructuredDataProps = {
  items: NonNullable<FaqPageData["content"]>["items"];
};

export const FaqStructuredData = ({ items = [] }: FaqStructuredDataProps) => {
  const faqItems = items.flatMap(({ question = "", answer = "" }) =>
    question.trim() && answer.trim() ? [{ question, answer }] : [],
  );

  return faqItems.length > 0 && <StructuredData type="faq" data={{ faqItems }} />;
};
