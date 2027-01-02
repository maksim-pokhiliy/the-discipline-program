export const signValue = (_input: {
  value: string;
  purpose: string;
  secret: string;
  expiresAt: Date;
}): string => {
  throw new Error("signValue is not implemented");
};

export const readSignedValue = (_input: {
  signed: string;
  purpose: string;
  secret: string | undefined;
  now: Date;
}): string | null => {
  throw new Error("readSignedValue is not implemented");
};
