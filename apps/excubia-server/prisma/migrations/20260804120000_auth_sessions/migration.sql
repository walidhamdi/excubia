-- Sessions & audit d'authentification.
--
-- ADDITIVE UNIQUEMENT : deux tables neuves, aucune colonne existante touchee,
-- aucune donnee lue ni ecrite. Rejouable a vide, annulable par deux DROP.
--
-- Les sessions en cours ne sont PAS invalidees : les access tokens deja
-- signes restent valables jusqu'a leur expiration, et le premier appel a
-- /auth/refresh de chaque client ouvre sa premiere famille. Personne n'est
-- deconnecte par cette migration.
--
-- NOTE. `prisma migrate diff` proposait en plus trois DROP INDEX
-- (DowntimeThreshold_companyId_idx, EscalationRule_companyId_idx,
-- KnowledgeBase_companyId_idx) : derive PREEXISTANTE entre le schema et les
-- migrations du lot escalade, sans aucun rapport avec l'authentification.
-- Ils sont volontairement exclus — une migration d'auth n'a pas a supprimer
-- des index d'escalade au passage.

-- CreateTable
CREATE TABLE "RefreshToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "revokedReason" TEXT,
    "userAgent" TEXT,
    "ip" TEXT,

    CONSTRAINT "RefreshToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthAuditLog" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "event" TEXT NOT NULL,
    "userId" TEXT,
    "email" TEXT NOT NULL,
    "companyId" TEXT,
    "ip" TEXT,
    "userAgent" TEXT,
    "detail" TEXT,

    CONSTRAINT "AuthAuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "RefreshToken_tokenHash_key" ON "RefreshToken"("tokenHash");

-- CreateIndex
CREATE INDEX "RefreshToken_userId_revokedAt_idx" ON "RefreshToken"("userId", "revokedAt");

-- CreateIndex
CREATE INDEX "RefreshToken_familyId_idx" ON "RefreshToken"("familyId");

-- CreateIndex
CREATE INDEX "RefreshToken_expiresAt_idx" ON "RefreshToken"("expiresAt");

-- CreateIndex
CREATE INDEX "AuthAuditLog_at_idx" ON "AuthAuditLog"("at");

-- CreateIndex
CREATE INDEX "AuthAuditLog_userId_at_idx" ON "AuthAuditLog"("userId", "at");

-- CreateIndex
CREATE INDEX "AuthAuditLog_email_at_idx" ON "AuthAuditLog"("email", "at");

-- CreateIndex
CREATE INDEX "AuthAuditLog_event_at_idx" ON "AuthAuditLog"("event", "at");

-- AddForeignKey
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

