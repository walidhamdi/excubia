-- Roles systeme modifiables par un SUPER_ADMIN : un role marque `customized`
-- garde ses permissions a la resynchronisation du demarrage.
ALTER TABLE "AccessRole" ADD COLUMN "customized" BOOLEAN NOT NULL DEFAULT false;
