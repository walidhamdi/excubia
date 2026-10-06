# Base de connaissances

Une fiche par **code erreur et par machine** (type + marque), qui s'enrichit à
chaque intervention. C'est la
mémoire des pannes de l'usine.

## Modèle — `KnowledgeBase`

| Champ | Rôle |
|---|---|
| `errorCode` | la clé métier : le code que le capteur `vision` lit sur l'écran HMI |
| `companyId` | **nullable**, mais toute fiche en a une (voir Scoping) |
| `title`, `machineType`, `brand` | identification |
| `symptoms[]`, `causes[]`, `solutions[]`, `partsNeeded[]` | le contenu, saisi par un admin |
| `avgRepairTime`, `skillRequired` | aide à la planification |
| `occurrences` | nombre de pannes **résolues** avec ce code sur ce type de machine |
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

## Quelle fiche pour quelle panne (EXCUBIA-46)

Règle unique, dans `src/knowledge/knowledge-card-key.ts`, partagée par la
lecture (`KnowledgeBaseHintProvider`) et l'écriture (`KnowledgeBaseRecorder`) :

1. même **société**, même **code**, même **type** et même **marque** ;
2. à défaut, une fiche **générique** de la société (saisie sans type ni marque) ;
3. sinon aucune — le recorder crée alors une fiche propre à cette machine.

La société est filtrée explicitement : la passerelle MQTT tourne hors requête,
sur un Prisma que rien ne scope. Avant ce correctif, la solution d'une autre
société pouvait être accrochée à un ordre.

`occurrences` n'avance **qu'à la résolution**, une fois par ordre.
`fetchHint` est une lecture pure. Les compteurs antérieurs au correctif sont
gonflés (jusqu'à ×2) et n'ont pas été recalculés.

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

- Les fiches créées **avant** EXCUBIA-46 ont été dédupliquées par code seul :
  une même fiche peut avoir compté les pannes de plusieurs types de machine.
  Elles restent rattachées au type/marque de la première machine résolue.
- Aucun index vectoriel / RAG n'existe dans le projet. L'analytics
  conversationnelle est un stub explicite (`answered: false`) — rien à scoper
  de ce côté aujourd'hui.
