import { ContentSection } from "@repo/ui";

import { CTASection } from "./cta-section";

type PageCTASectionProps = {
  id: string;
  title?: string | undefined;
  subtitle?: string | undefined;
  buttonText?: string | undefined;
  buttonHref?: string | undefined;
  lang?: string | undefined;
};

export const PageCTASection = ({
  id,
  title,
  subtitle,
  buttonText,
  buttonHref,
  lang,
}: PageCTASectionProps) => {
  return (
    <ContentSection id={id} surface="raised" lang={lang}>
      <CTASection
        title={title}
        subtitle={subtitle}
        buttonText={buttonText}
        buttonHref={buttonHref}
      />
    </ContentSection>
  );
};
