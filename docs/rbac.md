# Rôles & permissions (RBAC v2)

Excubia utilisait cinq rôles **codés en dur**. Ils sont désormais des **données**
— créables, nommables, modifiables — tandis que les permissions restent du
**code**.

```
   PERMISSIONS  ──  code, versionné, appliqué par les guards
        ↑            la base ne peut pas inventer un droit
        │            que le serveur ne vérifie pas
        │
     RÔLES      ──  données : un nom, une description, un ensemble de permissions
        ↑
        │
  UTILISATEURS  ──  un rôle chacun
```

**RBAC ≠ isolation tenant.** Les permissions disent **quelles actions** ; la
portée dit **sur quelles données**. Les deux se composent, l'une ne remplace
jamais l'autre. Voir [multi-tenant.md](multi-tenant.md).

---

## 1. Le catalogue — 59 permissions

Source unique : [`src/rbac/permissions.catalog.ts`](../apps/excubia-server/src/rbac/permissions.catalog.ts).
Une table de permissions en base serait le miroir d'une vérité qui vit ailleurs
— et un miroir dérive. L'interface le lit par `GET /roles/catalogue`.

### Plateforme (10) — jamais attribuables à un rôle de société

| Clé | Ce que ça permet |
|---|---|
| `company:read` | Voir la liste des sociétés clientes |
| `company:create` | Créer une société cliente et son compte administrateur |
| `company:update` | Modifier une société cliente |
| `company:rotate-enrollment-token` | Régénérer le secret d'enrôlement d'une société |
| `jetson:create` | Déclarer un boîtier dans le stock de la plateforme |
| `jetson:delete` | Supprimer définitivement un boîtier |
| `jetson:allocate` | Attribuer un boîtier à une société, ou le reprendre |
| `jetson:adopt` | Adopter ou ignorer un boîtier détecté |
| `jetson:read-detected` | Voir les boîtiers détectés pas encore configurés |
| `auditlog:read-platform` | Consulter les journaux de toutes les sociétés |

### Société (49)

| Ressource | Permissions |
|---|---|
| **zone** | `read` `create` `update` `delete` |
| **machine** | `read` `create` `update` `delete` · `bind-zone` · `assign-technician` · `sleep` · `reset` |
| **jetson** | `read` `update` `bind-machine` `command` |
| **event** | `read` `create` |
| **ticket** | `read` `create` `update` `assign` `close` `verify` — **pas de `delete`** |
| **reinforcement** | `request` `respond` |
| **escalation** | `read` `manage` `trigger` |
| **plannedstop** | `read` `create` `delete` |
| **knowledge** | `read` `create` `update` `delete` `validate` |
| **user** | `read` `create` `update` `delete` |
| **role** | `read` `manage` `assign` |
| **auditlog** | `read` |
| **analytics** · **systemhealth** · **learning** · **upload** | `read` · `read` · `manage` · `create` |

> **`ticket:delete` n'existe pas, et ce n'est pas un oubli.** Un ticket est la
> trace d'une intervention. Les deux endpoints `DELETE /repair-orders/:id` et
> `DELETE /tickets/:id` ont été **retirés** avec ce lot : jusque-là, la règle ne
> tenait qu'au fait qu'aucun front ne les appelait.
> `validation-coverage.spec.ts` échoue s'ils réapparaissent.

---

## 2. Les cinq rôles système

Seedés par la migration, **resynchronisés depuis le code à chaque démarrage** :
ils ne peuvent pas dériver, et une permission ajoutée au catalogue arrive
automatiquement chez `Super Admin`. Verrouillés 🔒 dans l'interface.

| Rôle | Permissions | Portée des données |
|---|---|---|
| **Super Admin** | les 59 | `PLATFORM` — traverse les sociétés |
| **Admin usine** | les 49 société | `COMPANY` |
| **Superviseur** | 28 | `COMPANY` |
| **Contrôleur** | 28 | `COMPANY` |
| **Technicien** | 28 | `ASSIGNED_ONLY` — ses machines assignées |

### Équivalence : aucun droit ne change à la bascule

Les 28 permissions des trois derniers rôles ne sont pas un choix : ce sont
**exactement** les 76 routes qui ne portaient aucun `@Roles`. Constat qui vaut
d'être dit — **`SUPERVISOR`, `CONTROLLER` et `TECHNICIAN` avaient les mêmes
droits serveur.** Ils ne différaient que par le menu et par la portée des
données. C'est précisément ce que la page Rôles permet enfin de corriger.

### Quatre permissions ouvertes par omission

`escalation:manage` · `plannedstop:create` · `plannedstop:delete` ·
`knowledge:delete` étaient accessibles à **tout compte authentifié** — par
oubli d'un `@Roles`, pas par décision. Un technicien pouvait supprimer les
règles d'escalade de son usine.

Elles sont **conservées** dans les rôles seedés (aucun droit ne change ce
jour-là) et **signalées** dans la matrice : *« ⚠️ ouverte à tous jusqu'ici »*.
Les retirer prend trois clics.

---

## 3. Modèle de données

```prisma
model AccessRole {
  id, slug, name, description
  companyId    String?    // null = rôle SYSTÈME, visible par toutes les sociétés
  isSystem     Boolean
  scopeKind    DataScope  // PLATFORM | COMPANY | ASSIGNED_ONLY
  permissions  String[]   // clés du catalogue
  @@unique([companyId, name])
}
model User { roleId String?  /* + `role` (enum) conservé — voir §6 */ }
model RoleAuditLog { action, actorId, actorEmail, companyId, target…, before, after }
```

**Table `AccessRole` et non `Role`** : Postgres refuse une table `Role` tant que
l'enum du même nom existe (une table crée implicitement un type homonyme —
erreur 42710). La première version de la migration a échoué dessus, proprement,
sur une copie des données réelles.

**`permissions String[]` et non une table de jointure** : une clé étrangère
devrait pointer vers une table de permissions, c'est-à-dire vers un miroir du
code. Le tableau se remplace en une instruction — donc atomiquement, jamais de
rôle à moitié modifié — et s'interroge par `= ANY(...)`.

**`RoleAuditLog` n'a aucune clé étrangère** et copie `actorEmail` /
`targetRoleName` / `targetUserEmail`. Un journal dont les lignes s'effacent avec
le compte qu'elles accusent n'est pas un journal : c'est précisément quand
quelqu'un efface ses traces qu'il faut qu'elles restent.

---

## 4. Garde-fous

### Anti-escalade de privilèges

Sans ces règles, `role:manage` serait la permission qui donne toutes les autres :
il suffirait de créer un rôle portant `company:create` et de se l'attribuer.

1. **On n'accorde que ce qu'on possède.** Toute permission mise sur un rôle doit
   figurer dans les permissions effectives de l'acteur, relues en base.
2. **Une permission plateforme n'atterrit jamais sur un rôle de société** — même
   si l'acteur la possède. Barrière redondante avec la première, et c'est
   volontaire : elle tient encore si la première tombe.
3. **`scopeKind: PLATFORM` est refusé** aux rôles personnalisés. La portée décide
   quelles données sans passer par les permissions : sans ce refus, on
   s'évaderait du tenant par la porte RBAC.
4. **Assigner un rôle exige de posséder toutes ses permissions.**
5. Le rôle **Super Admin ne s'attribue jamais via l'API** — il n'existe que par
   le seed.

### Anti-lockout

1. Un **rôle système** ne peut être ni modifié ni supprimé.
2. On ne peut pas **se retirer `role:manage`** de son propre rôle : la perte
   serait irréversible. Le reste de son propre rôle reste modifiable.
3. On ne peut pas **supprimer le rôle qu'on porte**.
4. On ne peut pas **changer son propre rôle**.
5. Un rôle **porté par au moins une personne ne se supprime pas** — contrôle
   applicatif *et* clé étrangère `RESTRICT`. `SET NULL` aurait vidé
   silencieusement le `roleId` de ses titulaires, qui ne l'auraient découvert
   qu'au premier refus.

---

## 5. Application

### `PermissionsGuard` — fail-closed, vérifié au démarrage

`@RequirePermission('machine:update')` sur chaque route. `RolesGuard` est
**retiré** : plus aucune route ne raisonne par nom de rôle. Un nom de rôle est
une catégorie de personnes, une permission est une action — la première ne se
compose pas (« et si un contremaître pouvait aussi… » finit en liste à
rallonge).

Trois refus : route sans mapping, permission hors catalogue, permission absente
du rôle (403 **nommant** ce qui manque).

**Le serveur refuse de démarrer** si une route HTTP n'est ni `@Public()`, ni
`@NoPermissionRequired('raison')`, ni `@RequirePermission(...)`
([`route-coverage.ts`](../apps/excubia-server/src/rbac/route-coverage.ts)). Un
refus à l'exécution se découvre en production, sur un utilisateur ; un refus au
démarrage se découvre en intégration continue, sur personne.

**Sept routes exemptées**, toutes déclarées et greppables : health, login,
enrôlement device (×2), `/auth/me`, `/auth/verify-password`, `/skills`.

### Effet immédiat, zéro confiance au jeton

`JwtAuthGuard` joint le rôle à sa relecture du compte. Modifier un rôle vaut
**dès la requête suivante** de ses porteurs, sans reconnexion — aucun droit
périmé ne survit dans un jeton signé pour 15 minutes. **Aucune décision
d'autorisation ne lit le JWT.**

Un compte **sans rôle n'a aucune permission** : il se connecte et se voit tout
refuser. C'est le bon défaut — un compte mal configuré ne doit pas être
tout-puissant.

---

## 6. L'enum `User.role` — ce qu'il reste

Il ne décide **plus d'aucune autorisation**. Il reste l'**ancre d'isolation** que
lisent `TenantPrisma` (bypass `SUPER_ADMIN`), les rooms de la passerelle temps
réel, le narrowing technicien de `machines.findAll` et
`assertTechnicianInCompany`. Sa valeur est désormais **dérivée du rôle attribué**
(`legacyEnumFor`) :

| `scopeKind` | `User.role` |
|---|---|
| `PLATFORM` | `SUPER_ADMIN` |
| `ASSIGNED_ONLY` | `TECHNICIAN` |
| `COMPANY` (rôle custom) | `SUPERVISOR` — même portée qu'un admin usine, sans en porter le nom |

**Corollaire : un compte sans `roleId` n'a aucune permission**, quel que soit
son enum. Il se connecte, puis tout lui est refusé. La migration
`20260804140000_rbac_roles` a rattaché les comptes existants à cette date. Le
seed pose `roleId` sur ceux qu'il crée depuis le 2026-09-22 (même règle : le
slug est l'enum en minuscules), et seulement s'il est vide. Avant cette
correction, sur une base neuve, les trois comptes du seed étaient sans rôle.

**Expand / contract.** La colonne est conservée en M1 : elle est l'ancre de
retour arrière — revenir coûte un `git revert`, pas une restauration de dump. Sa
suppression sera une **M2 distincte**, une fois le lot vérifié en conditions
réelles.

---

## 7. L'interface

**Réglages → 🔐 Rôles & permissions.** Réglages *configure* la société
(escalade, arrêts, apprentissage) ; **Personnel** *assigne*. Définir ce que
« Chef d'atelier » veut dire est une configuration ; dire que Karim en est un est
une assignation.

- **La liste** montre chaque rôle avec le nombre de droits et les domaines
  couverts, sans clic. Systèmes marqués 🔒 avec un bouton **⧉ Dupliquer**.
- **La matrice** se lit par ressource, chaque case portant sa description en
  langage clair. Trois états grisés distincts : *réservée à la plateforme*,
  *vous ne l'avez pas*, *⚠️ ouverte à tous jusqu'ici*.
- **Personnel** : le sélecteur liste systèmes + personnalisés de la société,
  chargés depuis le serveur. Ceux hors de la portée de l'acteur sont marqués
  *« — hors de votre portée »* : le serveur les refuserait, autant le dire avant
  le clic.

L'assignation passe par sa **propre route** (`POST /roles/assign/:userId`,
permission `role:assign`), distincte de `user:update` — corriger un numéro de
téléphone et distribuer des pouvoirs ne sont pas le même geste. Un profil « RH »
peut tenir les fiches à jour sans accorder de droits.

**Le gating front est de l'UX seulement.** `can(user, 'machine:update')` évite de
proposer une action qui échouerait ; le serveur fait foi et répond 403 en nommant
la permission manquante.

---

## 8. Piège d'exploitation — le client Prisma périmé dans le conteneur

**Symptôme** : des dizaines d'erreurs TypeScript du type
`Property 'accessRole' does not exist on type 'PrismaService'`,
`Property 'roleRef' does not exist on type 'UserInclude'`,
`'roleId' does not exist in type 'UserSelect'` — alors que `schema.prisma`
contient bien les modèles et que `npx tsc --noEmit` est **propre sur l'hôte**.

**Cause** : `docker-compose.yml` monte le code source en *bind mount*
(`.` → `/app`) mais `node_modules` en **volume nommé** :

```
bind    /home/…/apps/excubia-server  →  /app
volume  excubia-server_backend_node_modules  →  /app/node_modules
```

Le conteneur voit donc le schéma **à jour** et un client Prisma **généré avant
le lot**. Le volume nommé masque le `node_modules` de l'hôte : `prisma generate`
lancé sur l'hôte ne l'atteint jamais.

**Diagnostic** — comparer les deux côtés plutôt que supposer :

```bash
npx tsc --noEmit | grep -c 'error TS'                              # hôte
docker exec excubia-backend sh -c "cd /app && npx tsc --noEmit | grep -c 'error TS'"
docker exec excubia-backend sh -c \
  "grep -oE 'get (accessRole|refreshToken)\(' /app/node_modules/.prisma/client/index.d.ts"
```

**Correctif** — régénérer **des deux côtés**, jamais rustiner les sites d'appel :

```bash
npx prisma generate                                       # hôte
docker exec excubia-backend sh -c "cd /app && npx prisma generate"
```

> Ce piège s'est produit deux fois sur ce projet (client périmé, puis `dist`
> périmé). La règle : **toute modification de `schema.prisma` exige un
> `prisma generate` dans le conteneur**, pas seulement sur l'hôte.

Corollaire : si l'IDE affiche encore les erreurs après régénération, c'est son
serveur TypeScript qui a mis en cache les anciens `.d.ts` — le redémarrer
(*TypeScript: Restart TS Server*).

---

## 9. Variables d'environnement requises

`docker-compose.yml` fixe `NODE_ENV: production`. Deux réglages y sont donc
**obligatoires**, faute de quoi le serveur refuse de démarrer ou se dégrade en
silence :

| Variable | Défaut compose | Conséquence si absente |
|---|---|---|
| `CORS_ORIGINS` | `http://localhost:8088,http://localhost:5173` | **Le serveur refuse de démarrer** en production — sans quoi l'API répondrait `Allow-Origin: *` |
| `JWT_ACCESS_EXPIRES_IN` | `15m` | Repli sur `JWT_EXPIRES_IN` (24 h), ce qui **annule** l'intérêt du refresh token |
| `JWT_REFRESH_EXPIRES_IN` | `7d` | — |
| `JWT_ISSUER` / `JWT_AUDIENCE` | `excubia` / `excubia-api` | Un jeton émis pour une autre application avec le même secret serait accepté |

---

## 10. Limites connues

| | État |
|---|---|
| `Setting` reste `ownOrShared` | délibéré : valeurs plateforme surchargeables par société |
| Rôles personnalisés inter-sociétés | impossible par construction — un rôle appartient à une société |
| `M2` (suppression de `User.role`) | pas faite ; à déclencher après vérification réelle |
| Journal IAM | 200 dernières entrées, pas de pagination |

Voir aussi : [securite.md](securite.md) · [multi-tenant.md](multi-tenant.md)
