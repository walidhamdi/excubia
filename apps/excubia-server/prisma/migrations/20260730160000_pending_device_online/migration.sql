-- PendingDevice.online — presence live (le Jetson est-il joignable ?).
-- Additive, defaut true ; le sweep de discovery le passe a false quand
-- l'appareil ne repond plus (> PRESENCE_STALE_MS).
ALTER TABLE "PendingDevice" ADD COLUMN "online" BOOLEAN NOT NULL DEFAULT true;
