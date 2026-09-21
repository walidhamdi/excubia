# Base de connaissances

Une fiche par **code erreur**, qui s'enrichit à chaque intervention. C'est la
mémoire des pannes de l'usine.

## Modèle — `KnowledgeBase`

| Champ | Rôle |
|---|---|
| `errorCode` | la clé métier : le code que le capteur `vision` lit sur l'écran HMI |
| `companyId` | **nullable**, mais toute fiche en a une (voir Scoping) |
| `title`, `machineType`, `brand` | identification |
| `symptoms[]`, `causes[]`, `solutions[]`, `partsNeeded[]` | le contenu, saisi par un admin |
| `avgRepairTime`, `skillRequired` | aide à la planification |
| `occurrences` | compteur (voir Limites) |
| `validatedBy`, `lastValidatedAt` | qui a validé le contenu |

## Cycle de vie d'une fiche

1. **Un ordre est résolu avec un code erreur** → `KnowledgeBaseRecorder` crée
   une fiche **vide** (code, titre, machine) ou incrémente `occurrences`.
   Le système enregistre *qu'une* panne a eu lieu ; il ne prétend pas savoir
   *comment* la réparer.
2. **Un admin la complète** — page Base Connaissances.
3. **La panne suivante en profite** — `KnowledgeBaseHintProvider` accroche la
   solution connue à la description de l'ordre créé automatiquement :
   `« … | Solution connue: resserrer le guide-fil »`.

## Scoping — une base par société

**Décision (2026-08-01) : chaque société a SA base.**

Auparavant `ownOrShared` : une fiche sans société était visible par *toutes*
les usines. Comme les fiches naissent **sans société** (création automatique à
la résolution), elles étaient **toutes** partagées — la fiche KOMAX d'un client
s'affichait chez un client qui n'a aucun KOMAX.

- Règle Prisma : `KnowledgeBase: { where: byCompany, stampCompany: true }`
- `CLIENT_ADMIN` → ses fiches seulement. **404** sur celle d'une autre société,
  y compris par id direct.
- `SUPER_ADMIN` → piloté par le sélecteur (`?companyId=`) ; « Toutes » = tout.
- **Liste, filtres marque/type, création, édition** suivent le même scope.
- La colonne reste **nullable** : de futures « fiches plateforme » explicitement
  partagées restent possibles. Ce lot ne crée pas cette notion.

Migration : `20260801100000_scope_knowledge_base` — un `UPDATE` idempotent qui
rattache les fiches orphelines à la société la plus ancienne. Aucune
suppression, aucune colonne modifiée.

## Limites connues (non corrigées)

- `occurrences` est incrémenté **à chaque lecture** par `fetchHint`, et une
  seconde fois à la résolution. Il mesure donc « combien de fois la fiche a été
  consultée », pas « combien de fois la panne est arrivée ».
- `recordResolution` et `fetchHint` cherchent par `errorCode` **seul**, sans
  filtrer `machineType` / `brand` : deux machines différentes partageant un code
  partageraient la même fiche.
- Aucun index vectoriel / RAG n'existe dans le projet. L'analytics
  conversationnelle est un stub explicite (`answered: false`) — rien à scoper
  de ce côté aujourd'hui.
