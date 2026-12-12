import type { BankAppReturnOutcome } from "@/generated/prisma/enums";

export type BankAppReturnLogPage = {
  entries: {
    id: string;
    createdAt: string;
    outcome: BankAppReturnOutcome;
    destination: string;
    orderId: string | null;
    orderNumber: string | null;
  }[];
  nextCursor: string | null;
};
