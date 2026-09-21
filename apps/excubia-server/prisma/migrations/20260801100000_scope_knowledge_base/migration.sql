-- Rattache chaque fiche de connaissance a une societe.
--
-- La colonne `companyId` existe deja (lot multi-tenant) mais restait NULL sur
-- toutes les fiches : combinee a la regle de lecture « own OR shared », une
-- fiche sans societe etait visible par TOUTES les usines. La fiche KOMAX d'un
-- client s'affichait chez un client qui n'a aucun KOMAX.
--
-- La colonne reste NULLABLE — porte ouverte a de futures fiches plateforme
-- explicitement partagees. Ce lot ne cree pas cette notion : il se contente de
-- donner un proprietaire aux fiches orphelines, et la lecture ne partage plus.
--
-- DATA-SAFE : aucune suppression, aucune colonne modifiee. Un seul UPDATE, sur
-- les seules lignes orphelines. Rejouable sans effet (idempotent).

-- Societe de rattachement : la plus ancienne (« par defaut »). Sur une base ou
-- une seule societe existait avant le multi-tenant, c'est bien la sienne.
UPDATE "KnowledgeBase"
SET "companyId" = (SELECT id FROM "Company" ORDER BY "createdAt" ASC LIMIT 1)
WHERE "companyId" IS NULL
  AND EXISTS (SELECT 1 FROM "Company");
