import { Link, Section, Text } from "@react-email/components";

import { theme } from "../theme";
import { letterSetOf } from "../words";

type LinkFallbackProps = {
  url: string;
  language?: string | undefined;
};

export const LinkFallback = ({ url, language }: LinkFallbackProps) => (
  <Section style={theme.linkFallback}>
    <Text style={theme.mutedText}>{letterSetOf(language).texts.layout.copyLink}</Text>
    <Link href={url} style={theme.link}>
      {url}
    </Link>
  </Section>
);
