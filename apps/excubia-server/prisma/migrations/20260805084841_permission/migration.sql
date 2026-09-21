-- DropIndex
DROP INDEX "DowntimeThreshold_companyId_idx";

-- DropIndex
DROP INDEX "EscalationRule_companyId_idx";

-- DropIndex
DROP INDEX "KnowledgeBase_companyId_idx";

-- AlterTable
ALTER TABLE "AccessRole" RENAME CONSTRAINT "AccessAccessRole_pkey" TO "AccessRole_pkey";

-- RenameIndex
ALTER INDEX "AccessAccessRole_companyId_idx" RENAME TO "AccessRole_companyId_idx";

-- RenameIndex
ALTER INDEX "AccessAccessRole_companyId_name_key" RENAME TO "AccessRole_companyId_name_key";

-- RenameIndex
ALTER INDEX "AccessAccessRole_slug_key" RENAME TO "AccessRole_slug_key";
