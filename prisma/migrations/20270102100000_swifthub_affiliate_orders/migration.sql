BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TABLE "SwiftHubOrderAttribution" (
    "orderId" TEXT PRIMARY KEY REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "affiliateClickId" UUID NOT NULL,
    "items" JSONB,
    "grossVnd" BIGINT,
    "cancelledVnd" BIGINT NOT NULL DEFAULT 0,
    "returnedVnd" BIGINT NOT NULL DEFAULT 0,
    CHECK ("cancelledVnd" >= 0 AND "returnedVnd" >= 0 AND "cancelledVnd" + "returnedVnd" <= "grossVnd"),
    "revision" INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE "SwiftHubOrderCredential" (
    "tenantId" TEXT PRIMARY KEY,
    "digest" TEXT NOT NULL,
    "version" UUID NOT NULL
);

-- All order writers (admin, customer, POS and payment reconciliation) share this version.
CREATE FUNCTION advance_swifthub_order_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE "SwiftHubOrderAttribution" SET
        "revision" = "revision" + 1,
        "cancelledVnd" = CASE WHEN NEW."orderStatus" IN ('CANCELLED', 'DELETED') AND "grossVnd" IS NOT NULL
            THEN "grossVnd" - "returnedVnd" ELSE "cancelledVnd" END,
        "returnedVnd" = CASE WHEN NEW."paymentStatus" = 'REFUNDED' AND NEW."orderStatus" NOT IN ('CANCELLED', 'DELETED')
            AND "grossVnd" IS NOT NULL THEN "grossVnd" - "cancelledVnd" ELSE "returnedVnd" END
        WHERE "orderId" = NEW."id";
    RETURN NULL;
END;
$$;
CREATE TRIGGER swifthub_order_revision AFTER UPDATE ON "Order"
    FOR EACH ROW WHEN (
        OLD."updatedAt" IS DISTINCT FROM NEW."updatedAt" OR
        OLD."orderStatus" IS DISTINCT FROM NEW."orderStatus" OR
        OLD."paymentStatus" IS DISTINCT FROM NEW."paymentStatus" OR
        OLD."totalAmount" IS DISTINCT FROM NEW."totalAmount"
    ) EXECUTE FUNCTION advance_swifthub_order_revision();
COMMIT;
