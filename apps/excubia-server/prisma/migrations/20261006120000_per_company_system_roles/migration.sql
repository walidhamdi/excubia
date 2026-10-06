-- Roles de base PAR SOCIETE.
--
-- Avant : les roles systeme (client_admin, supervisor, controller, technician)
-- existaient une seule fois (companyId NULL) et toutes les societes pointaient
-- sur la meme ligne — modifier « Superviseur » chez A le modifiait chez B.
--
-- Apres : chaque societe a sa copie (meme slug, companyId = la societe).
-- Seul super_admin reste global : ses porteurs n'ont pas de societe.

-- 1. Unicite du slug : par societe, et globale pour les lignes sans societe
--    (Postgres tient deux NULL pour distincts : l'index partiel y supplee).
DROP INDEX "AccessRole_slug_key";
CREATE UNIQUE INDEX "AccessRole_companyId_slug_key" ON "AccessRole"("companyId", "slug");
CREATE UNIQUE INDEX "AccessRole_global_slug_key" ON "AccessRole"("slug") WHERE "companyId" IS NULL;

-- 2. Un role personnalise qui porte deja le nom d'un role de base bloquerait
--    la copie (unicite [companyId, name]) : on le renomme.
UPDATE "AccessRole" c
SET "name" = c."name" || ' (personnalisé)', "updatedAt" = NOW()
FROM "AccessRole" g
WHERE g."companyId" IS NULL AND g."isSystem" AND g."slug" <> 'super_admin'
  AND c."companyId" IS NOT NULL AND NOT c."isSystem" AND c."name" = g."name";

-- 3. Une copie par societe, avec les permissions ACTUELLES (une
--    personnalisation faite avant cette migration est conservee partout).
INSERT INTO "AccessRole" ("id","slug","name","description","companyId","isSystem","scopeKind","permissions","customized","createdAt","updatedAt")
SELECT gen_random_uuid(), g."slug", g."name", g."description", co."id", true, g."scopeKind", g."permissions", g."customized", NOW(), NOW()
FROM "AccessRole" g
CROSS JOIN "Company" co
WHERE g."companyId" IS NULL AND g."isSystem" AND g."slug" <> 'super_admin';

-- 4. Chaque compte pointe sur la copie de SA societe.
UPDATE "User" u
SET "roleId" = c."id"
FROM "AccessRole" g, "AccessRole" c
WHERE u."roleId" = g."id"
  AND g."companyId" IS NULL AND g."slug" <> 'super_admin'
  AND c."companyId" = u."companyId" AND c."slug" = g."slug";

-- 5. Plus personne ne doit porter un role de base global.
DO $$
DECLARE n integer;
BEGIN
  SELECT count(*) INTO n
  FROM "User" u JOIN "AccessRole" g ON g."id" = u."roleId"
  WHERE g."companyId" IS NULL AND g."slug" <> 'super_admin';
  IF n > 0 THEN
    RAISE EXCEPTION '% compte(s) sans societe portent un role de base global : rattachez-les a une societe avant de migrer', n;
  END IF;
END $$;

DELETE FROM "AccessRole" WHERE "companyId" IS NULL AND "isSystem" AND "slug" <> 'super_admin';
