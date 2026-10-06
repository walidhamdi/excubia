-- Echelle d'escalade SEQUENTIELLE.
--
-- Avant : `delayMinutes` etait CUMULE depuis l'ouverture de l'ordre (N1=0,
-- N2=15, N3=30), et chaque niveau se declenchait une seule fois.
-- Apres : `delayMinutes` est l'attente d'une reponse APRES CHAQUE ALERTE du
-- niveau, `maxAttempts` le nombre d'alertes avant de passer au suivant, et
-- l'ordre porte son niveau / sa tentative / sa prochaine echeance.

-- AlterTable
ALTER TABLE "EscalationLevel" ADD COLUMN     "maxAttempts" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "remindPrevious" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "EscalationNotification" ADD COLUMN     "attempt" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'ALERT';

-- AlterTable
ALTER TABLE "RepairOrder" ADD COLUMN     "escalationAckAt" TIMESTAMP(3),
ADD COLUMN     "escalationAckById" TEXT,
ADD COLUMN     "escalationAttempt" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "escalationExhaustedAt" TIMESTAMP(3),
ADD COLUMN     "escalationLevel" INTEGER,
ADD COLUMN     "escalationNextAt" TIMESTAMP(3),
ADD COLUMN     "escalationPausedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "EscalationEvent" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "userId" TEXT,
    "type" TEXT NOT NULL,
    "level" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EscalationEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PushToken" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PushToken_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EscalationEvent_ticketId_createdAt_idx" ON "EscalationEvent"("ticketId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "PushToken_token_key" ON "PushToken"("token");

-- CreateIndex
CREATE INDEX "PushToken_userId_idx" ON "PushToken"("userId");

-- CreateIndex
CREATE INDEX "EscalationNotification_ticketId_userId_idx" ON "EscalationNotification"("ticketId", "userId");

-- CreateIndex
CREATE INDEX "RepairOrder_status_escalationNextAt_idx" ON "RepairOrder"("status", "escalationNextAt");

-- AddForeignKey
ALTER TABLE "RepairOrder" ADD CONSTRAINT "RepairOrder_escalationAckById_fkey" FOREIGN KEY ("escalationAckById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EscalationEvent" ADD CONSTRAINT "EscalationEvent_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "RepairOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EscalationEvent" ADD CONSTRAINT "EscalationEvent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushToken" ADD CONSTRAINT "PushToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Conversion des delais cumules en delais relatifs, a comportement egal :
-- le niveau i attend desormais (delai du niveau i+1) - (delai du niveau i).
-- Le dernier niveau garde sa valeur (attente avant « echelle epuisee »).
-- Ordre de l'echelle : rang, puis creation — le meme que le moteur.
WITH ordered AS (
  SELECT "id",
         "delayMinutes",
         LEAD("delayMinutes") OVER (PARTITION BY "ruleId" ORDER BY "level", "createdAt") AS next_delay
  FROM "EscalationLevel"
)
UPDATE "EscalationLevel" l
SET "delayMinutes" = GREATEST(o.next_delay - o."delayMinutes", 0)
FROM ordered o
WHERE l."id" = o."id" AND o.next_delay IS NOT NULL;
