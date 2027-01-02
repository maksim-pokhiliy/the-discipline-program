const READ_LIMIT_MS = 5_000;

export const withinReadLimit = <TValue>(read: Promise<TValue>): Promise<TValue> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`The read has not answered in ${READ_LIMIT_MS} ms`)),
      READ_LIMIT_MS,
    );

    void read.then(resolve, reject).finally(() => clearTimeout(timer));
  });
