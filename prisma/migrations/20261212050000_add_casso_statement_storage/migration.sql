BEGIN;

CREATE TABLE "CassoStatementAccount" (
    "connectionId" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "label" TEXT,
    "bankName" TEXT,

    CONSTRAINT "CassoStatementAccount_pkey" PRIMARY KEY ("connectionId", "accountNumber")
);

CREATE TABLE "CassoStatementTransaction" (
    "id" SERIAL NOT NULL,
    "connectionId" TEXT NOT NULL,
    "accountNumber" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "bookedAt" TEXT,
    "description" TEXT,
    "reference" TEXT,
    "amount" TEXT,
    "currency" TEXT,
    "direction" TEXT,
    "raw" TEXT NOT NULL,

    CONSTRAINT "CassoStatementTransaction_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CassoStatementSync" (
    "connectionId" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CassoStatementSync_pkey" PRIMARY KEY ("connectionId")
);

CREATE INDEX "CassoStatementTransaction_connectionId_bookedAt_id_idx"
    ON "CassoStatementTransaction" ("connectionId", "bookedAt" DESC, "id" DESC);

CREATE INDEX "CassoStatementTransaction_connectionId_accountNumber_booked_idx"
    ON "CassoStatementTransaction" ("connectionId", "accountNumber", "bookedAt" DESC, "id" DESC);

CREATE UNIQUE INDEX "CassoStatementTransaction_connectionId_accountNumber_finger_key"
    ON "CassoStatementTransaction" ("connectionId", "accountNumber", "fingerprint");

COMMIT;
