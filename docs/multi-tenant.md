# Isolation par société

Le serveur fait foi. Les contrôles de rôle côté front sont du confort
d'affichage.

## Mécanisme

`TenantPrisma` (extension Prisma) injecte le filtre société dans **chaque**
requête, à partir du contexte de la requête HTTP (`AsyncLocalStorage`).

- `SUPER_ADMIN` → **non scopé** (il n'appartient à aucune société). Le
  sélecteur du dashboard passe `?companyId=` que les services traduisent via
  `resolveCompanyFilter` / `companyIdScope`.
- Tout autre rôle → borné à sa société. Un `companyId` étranger est **refusé**
  (403), jamais silencieusement corrigé.
- **MQTT et crons** s'exécutent hors contexte : ils utilisent le client BRUT,
  par construction (un boîtier peut n'appartenir à aucune société).

## État du scoping par modèle

| Modèle | Rattachement | Règle |
|---|---|---|
| `Company` | lui-même | `{ id: companyId }`, création interdite hors SUPER_ADMIN |
| `Zone`, `Machine`, `User`, `Jetson` | direct | `byCompany` + estampille à la création |
| `Event`, `RepairOrder`, `PlannedStop`, `MachineTechnician` | via `machine` | |
| `ValidationRequest` | **direct** | `companyId` **dénormalisé** depuis la machine |
| `ValidationTarget` | via `request` | clé composite `(requestId, userId)` |
| `EscalationRule` | direct | les niveaux et destinataires suivent par relation au parent ; `companyId` jamais modifiable |
| `JetsonHeartbeat` | via `jetson` | |
| `EscalationRule`, `DowntimeThreshold` | direct | |
| `EscalationLevel`, `EscalationLevelUser` | via la règle parente | |
| `EscalationNotification`, `DowntimeAlert`, `ReinforcementRequest` | via le ticket | |
| `KnowledgeBase` | direct | `byCompany` — **une base par société** |
| `Setting` | direct | `ownOrShared` — voir ci-dessous |

### Le cas `Setting`

Seul modèle encore en `ownOrShared`, **volontairement** : `companyId` null =
valeur par défaut plateforme, qu'une société surcharge. Sans ce repli, chaque
nouvelle société devrait tout redéfinir avant de fonctionner.

## Écueils rencontrés (et corrigés)

- **Le filtre en lecture ne suffit pas.** `PUT /escalation/rules/:id` acceptait
  un `companyId` dans le corps : un admin pouvait déplacer sa règle chez le
  voisin. Les mutations utilisent désormais une **liste blanche** de champs.
- **Le serveur peut filtrer sans que l'écran le demande.** Plusieurs pages
  oubliaient `?companyId=` (tickets, analytics, événements, escalade, KB) :
  le serveur était correct, la requête ne lui demandait rien.
- **Le socket ne filtre pas par sélecteur.** Un `SUPER_ADMIN` est dans la room
  `platform` et reçoit tout — c'est correct, il y a droit. Le dashboard crible
  les messages entrants sur les machines qu'il affiche.

## Une dénormalisation assumée — `ValidationRequest.companyId`

`ValidationRequest` porte `companyId` **en propre** plutôt que de le lire par la
relation `machine`. C'est la seule dénormalisation de scoping du schéma, et elle
est délibérée : le filtrage tenant et la file du technicien s'appliquent à
chaque requête sur ce modèle, et passer par la jointure coûterait sur le chemin
le plus chaud.

Le risque de la dénormalisation — deux sources de vérité qui divergent — est
borné par le déclencheur `validationRequest_freezeSnapshot_trg`, qui interdit la
réécriture de l'instantané de création.
