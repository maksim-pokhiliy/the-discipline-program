import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { Accordion, AccordionDetails, AccordionSummary, Stack, Typography } from "@mui/material";

import { type FaqPageData } from "@repo/contracts/cms/pages";
import { ContentSection } from "@repo/ui";

type FaqSectionProps = {
  content: NonNullable<FaqPageData["content"]>;
  lang?: string | undefined;
};

export const FaqSection = ({ content, lang }: FaqSectionProps) => {
  return (
    <ContentSection lang={lang} id="faq-content" title={content.title} subtitle={content.subtitle}>
      <Stack>
        {(content.items ?? []).map((item, index) => (
          <Accordion key={item.id ?? index} variant="outlined">
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Typography variant="h3">{item.question}</Typography>
            </AccordionSummary>

            <AccordionDetails sx={{ pt: 0 }}>
              <Typography variant="h5" color="text.secondary">
                {item.answer}
              </Typography>
            </AccordionDetails>
          </Accordion>
        ))}
      </Stack>
    </ContentSection>
  );
};
