-- Phase 2 — Backend Vocabulary Alignment (PR A)
-- Rename Ticket -> RepairOrder. No data loss: every operation is a pure
-- catalog rename (ALTER TYPE / ALTER TABLE / ALTER INDEX / ALTER ... RENAME
-- CONSTRAINT). Row contents and FK column names are preserved verbatim,
-- so the JSON shape returned to dashboard/mobile clients is identical.
--
-- A read-only VIEW "Ticket" mirroring the new "RepairOrder" table is created
-- last so any direct-SQL consumer (analytics, BI, scripts) that still queries
-- the old table name continues to work without code changes.

-- 1. Enums -------------------------------------------------------------------
ALTER TYPE "TicketStatus"   RENAME TO "RepairOrderStatus";
ALTER TYPE "TicketPriority" RENAME TO "RepairOrderPriority";

-- 2. Table -------------------------------------------------------------------
ALTER TABLE "Ticket" RENAME TO "RepairOrder";

-- 3. Primary key & indexes ---------------------------------------------------
ALTER TABLE "RepairOrder" RENAME CONSTRAINT "Ticket_pkey" TO "RepairOrder_pkey";
ALTER INDEX "Ticket_eventId_key" RENAME TO "RepairOrder_eventId_key";

-- 4. Foreign keys originating in the renamed table ---------------------------
ALTER TABLE "RepairOrder" RENAME CONSTRAINT "Ticket_machineId_fkey" TO "RepairOrder_machineId_fkey";
ALTER TABLE "RepairOrder" RENAME CONSTRAINT "Ticket_eventId_fkey"   TO "RepairOrder_eventId_fkey";
ALTER TABLE "RepairOrder" RENAME CONSTRAINT "Ticket_userId_fkey"    TO "RepairOrder_userId_fkey";

-- 5. Backward-compatibility alias --------------------------------------------
-- Read-only mirror so existing direct-SQL consumers keep working. New code
-- and Prisma client both target "RepairOrder" directly; writes never go
-- through this view.
CREATE VIEW "Ticket" AS SELECT * FROM "RepairOrder";
