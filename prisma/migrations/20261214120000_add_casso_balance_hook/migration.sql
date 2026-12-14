-- CreateEnum
CREATE TYPE "CassoBalanceConnectionStatus" AS ENUM ('PENDING', 'ACTIVE', 'ERROR', 'PAUSED', 'REMOVED', 'REJECTED');

-- CreateTable
CREATE TABLE "casso_connections" (
    "account_id" TEXT NOT NULL,
    "grant_id" TEXT,
    "pt_token" TEXT,
    "status" "CassoBalanceConnectionStatus" NOT NULL DEFAULT 'PENDING',
    "error_message" TEXT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "casso_connections_pkey" PRIMARY KEY ("account_id")
);

-- CreateTable
CREATE TABLE "casso_accounts" (
    "account_id" TEXT NOT NULL,
    "account_number" TEXT NOT NULL,
    "balance" DECIMAL(65,30),
    "balance_at" TIMESTAMPTZ(3),
    "balance_received_at" TIMESTAMPTZ(3),
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "casso_accounts_pkey" PRIMARY KEY ("account_id","account_number")
);

-- CreateTable
CREATE TABLE "casso_balance_events" (
    "id" SERIAL NOT NULL,
    "account_id" TEXT NOT NULL,
    "grant_id" TEXT NOT NULL,
    "transaction_id" TEXT NOT NULL,
    "account_number" TEXT NOT NULL,
    "amount" DECIMAL(65,30) NOT NULL,
    "currency" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "running_balance" DECIMAL(65,30),
    "transaction_datetime" TIMESTAMPTZ(3) NOT NULL,
    "environment" TEXT NOT NULL,
    "bank_name" TEXT,
    "raw_json" TEXT NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "casso_balance_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "casso_webhook_log" (
    "id" SERIAL NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "type" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "grant_id" TEXT,
    "signature_ok" BOOLEAN NOT NULL,
    "status_code" INTEGER NOT NULL,
    "raw_body" TEXT,

    CONSTRAINT "casso_webhook_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "casso_connections_grant_id_key" ON "casso_connections"("grant_id");

-- CreateIndex
CREATE INDEX "casso_balance_events_grant_id_transaction_datetime_idx" ON "casso_balance_events"("grant_id", "transaction_datetime");

-- CreateIndex
CREATE INDEX "casso_balance_events_account_id_account_number_transaction__idx" ON "casso_balance_events"("account_id", "account_number", "transaction_datetime");

-- CreateIndex
CREATE INDEX "casso_balance_events_transaction_datetime_id_idx" ON "casso_balance_events"("transaction_datetime", "id");

-- CreateIndex
CREATE UNIQUE INDEX "casso_balance_events_grant_id_transaction_id_key" ON "casso_balance_events"("grant_id", "transaction_id");

-- CreateIndex
CREATE INDEX "casso_webhook_log_received_at_idx" ON "casso_webhook_log"("received_at");

-- AddForeignKey
ALTER TABLE "casso_accounts" ADD CONSTRAINT "casso_accounts_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "casso_connections"("account_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "casso_balance_events" ADD CONSTRAINT "casso_balance_events_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "casso_connections"("account_id") ON DELETE RESTRICT ON UPDATE CASCADE;
