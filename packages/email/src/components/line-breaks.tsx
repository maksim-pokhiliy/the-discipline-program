import { Fragment } from "react";

const LINE_BREAK = /\r\n|\r|\n/;

type LineBreaksProps = {
  text: string;
};

export const LineBreaks = ({ text }: LineBreaksProps) =>
  text.split(LINE_BREAK).map((line, index) => (
    <Fragment key={index}>
      {index === 0 ? null : <br />}
      {line}
    </Fragment>
  ));
