import { prisma } from "../../db/client";
import { withMappedErrors } from "../../utils";

export const NOT_FOUND = "NOT_FOUND";
export const NO_ANSWER = "NO_ANSWER";

const storeInvoice = async (id: string, providerRef: string): Promise<void> => {
  const unheld = { id, providerRef: null };

  await prisma.purchase.updateMany({
    where: {
      ...unheld,
      OR: [
        { stage: { not: "CLOSED" } },
        { failureCode: null },
        { failureCode: { not: NOT_FOUND } },
      ],
    },
    data: { providerRef },
  });
  await prisma.purchase.updateMany({
    where: { ...unheld, stage: "CLOSED", failureCode: NOT_FOUND },
    data: { providerRef, stage: "UNCONFIRMED", failureCode: NO_ANSWER },
  });
};

export const holdInvoice = (id: string, providerRef: string): Promise<void> =>
  withMappedErrors(storeInvoice(id, providerRef), "Purchase");
