export const afterAnswer = (_task: () => Promise<unknown>): void => {
  throw new Error("afterAnswer is not implemented");
};
