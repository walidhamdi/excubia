# Ordres de réparation groupés par machine

Une machine qui enchaîne les épisodes noyait la liste : dix-huit lignes
`CRITICAL — Surconsommation detectee` pour un seul équipement. La vue groupée
montre **une ligne par machine**, dépliable.

---

## 1. La règle de fer — agrégation de présentation, rien d'autre

**Aucun `RepairOrder` n'est fusionné, modifié ni supprimé.** Chaque épisode garde
sa ligne : cette liste est de l'historique d'exploitation et du contexte
d'apprentissage. Ce qui s'y trouve doit y rester.

La preuve n'est pas dans un commentaire. Chaque réponse porte `totalOrders`, et
la propriété

```
Σ groups[].count === totalOrders === total de la vue plate, sous les mêmes filtres
```

est vérifiable **à chaque appel**, pas seulement en test. L'interface l'affiche :
*« 7 machines • 34 ordres au total »*.

Elle est vraie **par construction** et non par coïncidence : le prédicat de
filtrage (`filterClause`) est écrit **une seule fois** et partagé par la requête
d'agrégat et par celle des totaux. Les deux ne peuvent pas diverger.

---

## 2. L'endpoint

```
GET /repair-orders/grouped
    ?status=OPEN & priority=CRITICAL & search=surconsommation
    &companyId=<uuid>          (SUPER_ADMIN seul — le sélecteur du dashboard)
    &page=0 & pageSize=25      (pageSize borné à 100)
```

Permission `ticket:read`, mêmes gardes que la liste plate.

> **Déclarée avant `@Get(':id')`.** Nest résout dans l'ordre de déclaration :
> placée après, `/grouped` serait capturée par `:id` et traitée comme un
> identifiant d'ordre.

### Réponse

```jsonc
{
  "groups": [
    {
      "machine": { "id": "8f2c…", "name": "MA-SK-02", "zone": "SK-ZONE3" },
      "count": 18,
      "highestPriority": "CRITICAL",
      "latestCreatedAt": "2026-08-05T17:13:35.000Z",
      "latestPreview": "Surconsommation detectee: 99.79A",
      "latestErrorCode": "OVERCURRENT"
    }
  ],
  "page": 0, "pageSize": 25,
  "totalGroups": 7,
  "totalOrders": 34      // Σ des count — la réconciliation, mesurable
}
```

**L'unité de pagination est la machine**, pas l'ordre. `totalGroups` et
`totalOrders` portent sur l'**ensemble filtré**, pas sur la page.

**Ordre** : sévérité d'abord (`highestPriority DESC`), puis activité récente.
Une machine avec un `CRITICAL` ancien passe devant une machine plus récente qui
plafonne à `HIGH`.

---

## 3. `MAX(priority)` sans table de rang

Postgres ordonne les enums par **ordre de déclaration**, et
`RepairOrderPriority` est déclaré `LOW < MEDIUM < HIGH < CRITICAL`. L'ordre
technique **est** donc l'ordre de sévérité :

```sql
MAX(priority)   -- nu, aucun CASE
```

(Le SQL brut est de toute façon requis : Prisma `groupBy._max` ne supporte pas
les enums.)

> ⚠️ **Ce n'est pas garanti à vie, et c'est pourquoi un test l'épingle.**
> L'ordre `pg_enum` peut diverger de `schema.prisma` — dans cette même base,
> `RepairOrderStatus` a un ordre physique (`… RESOLVED, CLOSED, VERIFIED …`)
> différent du schéma, parce qu'un `ALTER TYPE … ADD VALUE` a inséré des valeurs
> après coup.
>
> Un test lit `pg_enum` et assère `LOW < MEDIUM < HIGH < CRITICAL`. Il échoue le
> jour où quelqu'un ajoute une priorité au mauvais endroit — c'est-à-dire
> **avant** que `MAX()` ne devienne faux en silence.

---

## 4. Isolation tenant — `$queryRaw` échappe à `TenantPrisma`

**Le point le plus important de ce lot.**

L'extension tenant n'intercepte que `query.$allModels.$allOperations`. Une
requête brute n'est pas une opération de modèle : **elle n'est pas filtrée du
tout.**

Le filtre société est donc la **seule** frontière de cette requête, et il est
rendu impossible à oublier :

```ts
requireCompanyScope(user, companyId)   // LÈVE plutôt que de renvoyer « pas de filtre »
```

- rôle tenant sans société → `403`
- rôle tenant réclamant une autre société → `403` (**pas** une liste vide : un
  résultat vide se confondrait avec « cette société n'a rien »)
- `SUPER_ADMIN` → `null` autorisé, seul cas légitime

Dans le SQL, la clause est **toujours présente**, jamais conditionnelle :

```sql
WHERE (${companyId}::text IS NULL OR m."companyId" = ${companyId})
```

Le service injecte le client **brut** pour cette requête, délibérément : passer
le client tenant donnerait l'illusion d'une protection absente ici.

> Ce projet a connu ce défaut sur le chemin d'ingestion (résolution par nom sans
> filtre société). On n'en fabrique pas le jumeau en lecture.

---

## 5. Deux niveaux

| Niveau | Requête |
|---|---|
| **1 — groupes** | `GET /repair-orders/grouped` — agrégats, paginé par machine |
| **2 — expansion** | `GET /repair-orders?machineId=<id>` — **l'endpoint existant**, aucun second pipeline |

Le clic déplie et charge les ordres de cette machine, rendus avec la même ligne
que la vue plate, action **⚙️ Détail** incluse → `TicketDetailModal` inchangée.

**Le cache est conservé au repli** : replier puis redéplier est le geste le plus
fréquent, et refaire l'appel ferait clignoter l'écran.

### Une correction au passage

`findByMachine` ne recevait ni `user` ni `companyId` — il reposait sur le seul
`TenantPrisma`. Correct pour un rôle tenant, mais un `SUPER_ADMIN` n'est pas
scopé : le sélecteur de société était **ignoré**. Conséquence concrète de la vue
groupée : il voyait les bons groupes et pouvait déplier une machine hors de la
société sélectionnée.

Les deux paramètres sont désormais transmis, et restent **facultatifs** — les
appelants existants gardent exactement leur comportement.

---

## 6. Filtres — avant le groupement, côté serveur

`status`, `priority` et `search` s'appliquent **avant** `GROUP BY`. Conséquence
directe : **chercher un texte de problème fait remonter les machines dont les
ordres correspondent**. Ce n'est pas un traitement particulier, c'est l'ordre des
opérations.

L'aperçu suit le filtre (`LEFT JOIN LATERAL` sur le jeu filtré) : chercher
`vibration` n'affiche pas l'aperçu d'un ordre de surcourant.

> **Différence de comportement à connaître.** La vue plate filtre, trie et
> pagine **côté client** sur un fetch complet ; la vue groupée le fait **côté
> serveur** (débounce 300 ms, recherche étendue au code erreur et à la zone).
> Les mêmes contrôles n'ont donc pas exactement le même comportement selon la
> vue. Aligner la vue plate serait une refonte, hors périmètre.

---

## 7. Interface

**Bascule** `🗂️ Vue groupée` / `📋 Vue liste` dans l'en-tête, **groupée par
défaut**. La vue plate reste entière et joignable — elle garde sa valeur quand on
cherche un ordre précis plutôt qu'un état de parc.

```
▸  MA-SK-02          [18]  [CRITICAL]  Surconsommation detectee: 99.79A   05/08/2026 17:13
   SK-ZONE3
```

Composant dédié [`GroupedOrdersTable`](../apps/excubia-dashboard/src/components/GroupedOrdersTable.tsx)
plutôt qu'une extension de `DataTable` : celui-ci sert cinq écrans qui
fonctionnent, et lui ajouter l'expansion leur ferait porter un risque de
régression pour un besoin qu'un seul a.

### Temps réel

`ticket:new` / `ticket:update` incrémentent un compteur ; la vue groupée
**recharge sa page courante** et vide le cache d'expansion.

Incrémenter un compteur côté client serait faux : un ordre nouveau peut changer
la priorité maximale du groupe, l'ordre de tri **et** l'appartenance à la page.
Une désynchronisation silencieuse sur un écran d'exploitation coûte plus cher
qu'une seconde de latence.

---

## 8. Performance — pas d'index, pour l'instant

`RepairOrder` n'a **aucun index** hors `id` et `eventId`. La requête groupée fait
un `Seq Scan` :

```
HashAggregate → Hash Join → Seq Scan on "RepairOrder"   (34 lignes, 0,12 ms)
```

Sur 34 ordres, poser un index serait du bruit. Le DDL, pour quand le volume le
justifiera (ordre de grandeur : quelques dizaines de milliers) :

```sql
CREATE INDEX CONCURRENTLY "RepairOrder_machineId_status_createdAt_idx"
  ON "RepairOrder" ("machineId", status, "createdAt" DESC);
CREATE INDEX CONCURRENTLY "Machine_companyId_idx" ON "Machine" ("companyId");
```

Le second sert aussi l'expansion et tout le reste de l'écran. **Migration
séparée, sur décision explicite.**

---

## 9. Limites connues

| | |
|---|---|
| `findByStatus` ne type que 5 des 7 statuts | `VERIFIED` et `REOPENED` manquent à la signature — *hors périmètre* |
| Vue plate : filtres et pagination côté client | Divergence de comportement avec la vue groupée (§6) |
| Pas d'index sur `RepairOrder` | Assumé au volume actuel (§8) |

Voir aussi : [multi-tenant.md](multi-tenant.md) · [rbac.md](rbac.md)
