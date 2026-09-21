# Escalade — tranches livrées, tranches ouvertes

Le lot d'inspection a découpé l'épopée « escalade → étiquetage post-correctif →
base de connaissances » en 9 tranches. **Trois sont livrées** : celles que le
rapport désignait comme parallélisables et **sans risque pour le chemin des
étiquettes**.

Les tranches 4 et 5 — basculer le routage des demandes de validation sur
l'échelle, retirer `MachineTechnician` — restent **fermées** : ce sont les
portes à sens unique, et elles demandent des arbitrages.

---

## Tranche 1 — règles attachées à une machine

`EscalationRule.machineId` (nullable) devient l'**étape 0** de la chaîne
d'appariement, avant zone / marque / type.

```
0. machineId = cette machine          ← NOUVEAU, le plus spécifique
1. zone + marque + type
2. zone + marque
3. zone + type
4. zone
5. marque
6. priorité
7. isDefault
```

**Une règle qui nomme la machine ne peut pas être un hasard** : elle a été
écrite pour elle. Elle passe donc avant toute correspondance par zone ou par
marque, qui sont des approximations utiles mais des approximations.

**Additif, sans effet sur l'existant.** Les 4 règles en base ont `machineId =
NULL` et s'apparient exactement comme avant — un test le vérifie. Les étapes 1
à 7 portent désormais `machineId: null` dans leur filtre : sans cela, une règle
machine serait retrouvée par la recherche « zone » d'une **autre** machine.

Dans l'interface (Réglages · Escalade), un sélecteur « Machine ciblée » ; les
critères sont grisés dès qu'une machine est désignée.

---

## Tranche 2 — la notification part vraiment

Le moteur existait déjà et était plus complet qu'annoncé : `EscalationCronService`
scanne toutes les 30 s, monte les niveaux quand `delayMinutes` est écoulé, et
s'arrête dès que l'ordre quitte `OPEN`.

**Mais la ligne en base était le point final** — le code portait
`// TODO: Envoyer la vraie notification (push, sms, email)`. Une échelle qui
grimpe sans que le téléphone sonne n'escalade rien.

[`EscalationDeliveryService`](../apps/excubia-server/src/escalation/escalation-delivery.service.ts)
est le maillon manquant, **et rien d'autre** : il ne décide ni qui notifier ni
quand — cela reste au cron et aux règles. Il transporte.

- **Destinataires dédupliqués.** Le cron crée une ligne par (personne × canal) ;
  quelqu'un joignable par push *et* SMS apparaît deux fois. Deux notifications
  identiques n'avertissent pas deux fois mieux — elles apprennent à ignorer.
  Les **traces**, elles, restent une par canal.
- **Un niveau sans destinataire est signalé** en `WARN`. C'est un défaut de
  configuration, pas un état normal ; le taire laisserait croire à une escalade
  partie.

> **Pourquoi le push échappe à `NOTIFICATIONS_ENABLED`.** Ce drapeau a été posé
> pour couper le **spam de diffusion** — « Jetson hors ligne » réémis toutes les
> 30 s à tout le dashboard. Une escalade n'est pas de la diffusion : elle vise
> nommément les personnes d'un niveau, sur un fait qui les concerne.
> L'émission WebSocket `escalation:triggered` — un bandeau pour **tout le
> monde** — **reste gatée**. On livre à ceux qui doivent agir, on ne rallume pas
> le bandeau.

### Accusé de réception

`EscalationNotification.responded` / `respondedAt` existaient depuis l'origine et
n'étaient **écrites nulle part**. Prendre un ordre en charge
(`PUT /repair-orders/:id/assign`) les remplit désormais — pour **toutes** les
notifications ouvertes de l'ordre, pas seulement le niveau courant : quand
quelqu'un s'en saisit, les niveaux inférieurs n'ont plus rien à faire non plus.

C'est la mesure qui permettra de répondre à *« nos escalades servent-elles à
quelque chose ? »*.

---

## Tranche 8 — historique de pannes

`GET /machines/:id/fault-history` — permission **`ticket:read`** et non
`machine:read` : ce sont des ordres de réparation qu'on expose, avec leurs
rapports et leurs enregistrements. **Le droit suit la donnée, pas l'URL.**

À ne pas confondre avec `/timeline`, qui liste les **relevés capteurs** — des
dizaines de milliers de lignes, illisibles pour un humain. Celui-ci liste les
**pannes** : ce qui s'est cassé, qui l'a réparé, comment, avec quels
enregistrements.

Affiché **avant** la timeline dans le panneau machine : c'est ce qu'on vient
lire en arrivant. *« Ce roulement, on l'a déjà changé il y a trois semaines »*
est l'information qui fait gagner une heure — et elle **existait déjà en base**,
simplement personne ne la demandait.

**Lecture seule, aucune donnée nouvelle.** Le temps de réparation est **calculé**
(`resolvedAt − createdAt`), pas stocké — et il mesure *ouverture → résolution*,
donc **inclut l'attente avant prise en charge**. Le vrai temps de réparation
demanderait de dater la prise en charge : c'est la tranche 6.

---

## Un défaut d'isolation corrigé au passage

`KnowledgeBaseRecorder` dédupliquait par `findFirst({ where: { errorCode } })`
**sans filtre société**. `TenantPrisma` borne cette lecture pour un rôle tenant,
**pas pour un SUPER_ADMIN** — dont la résolution incrémentait donc la fiche
d'une **autre** usine, la première portant ce code erreur. Les codes KOMAX étant
les mêmes partout, le cas n'avait rien de théorique.

Le filtre est désormais explicite et la fiche créée porte sa société.

---

## Le lot « accepter / résoudre » — livré

L'escalade est désormais **par machine**, ses délais **absolus depuis
l'ouverture**, et le seul geste du terrain est **accepter**.

### Ce qui a changé

| Avant | Maintenant |
|---|---|
| `PUT /assign` + `PUT /start` depuis le mobile | **`POST /:id/accept`**, un seul appel, arbitré par la base |
| deux `update` — le second écrasait le premier en silence | `updateMany … acceptedByUserId: null` : le premier gagne, le second reçoit un **409 nommant** celui qui a pris |
| `feedbackBy` déclaré dans le corps de `/resolve` | `resolvedByUserId` et `feedbackBy` viennent **du jeton** |
| une machine sans politique ouvrait un ordre que personne ne recevait | **refus** — MQTT s'arrête, l'API renvoie un 400 nommant la machine |

**`PUT /assign` reste en place** — plus aucun client ne l'appelle, et aucun
écran du dashboard ne permet d'affecter quelqu'un d'autre. C'est une porte
laissée ouverte pour un besoin futur, pas un chemin vivant.

### Pourquoi l'atomicité n'est pas un détail

Une escalade prévient **plusieurs personnes du même niveau, simultanément**.
Deux d'entre elles appuieront tôt ou tard en même temps. Le refus n'est pas un
échec technique à taire : *« Karim a déjà pris cette intervention »* est
l'information qui évite un déplacement.

Côté mobile, `api` ne lève **jamais** sur un statut d'erreur — il renvoie le
corps. Le second technicien aurait donc vu « ✅ pris en charge » **après un
409**. La prise atomique du serveur aurait été annulée par le client ; les deux
gestes qui engagent quelqu'un durcissent désormais ce contrat.

### « Pas de politique, pas d'ordre » — signaler d'abord, refuser ensuite

Le `WARN` a précédé le blocage d'un lot entier, le temps que l'encart
**Réglages · Escalade → machines sans politique** soit lu et que les règles du
parc soient converties. Au moment de la bascule : **0 machine émettrice sans
politique**. L'`Event` est écrit **avant** le point de refus — la télémétrie et
la trace de la panne survivent intactes.

### Le test qui manquait

[`test/workflow-terrain.e2e-spec.ts`](../apps/excubia-server/test/workflow-terrain.e2e-spec.ts)
parcourt la chaîne entière : panne → `Event` → ordre → N1 → N2 → acceptation →
**arrêt de l'escalade** → résolution → étiquette.

Chaque maillon avait déjà son test, et tous passaient pendant que la chaîne était
rompue. Un test par maillon ne dit rien de la chaîne.

---

## Ce qui reste ouvert

| Tranche | Pourquoi elle attend |
|---|---|
| **4** — router les validations par l'échelle | **🔴 chemin des étiquettes.** Change qui annote : avant le technicien assigné, après celui qui décroche. Les deux populations ne sont pas comparables — il faudra un `routingVersion` |
| **5** — retirer `MachineTechnician` | **🔴 irréversible.** `assertTechnicianInCompany` et le narrowing `ASSIGNED_ONLY` en dépendent : un technicien ne verrait plus « ses » machines. Ce n'est pas une suppression, c'est un déplacement de la notion d'appartenance |
| **6** — dossier de résolution | **largement livré depuis.** `resolvedByUserId`, `actionTaken`, `feedbackSubcategory`, `faultType` et la taxonomie `rootCause` sont écrits par le contrat v2 (voir [validation-requests.md](validation-requests.md) § 4b). Reste `partsUsed`, qui existe et dort toujours |
| **7** — vidéo | dépend de 6. MinIO est prêt ; seuls le type MIME et la limite de corps sont à revoir |
| **9** — KB depuis les résolutions | dépend de 6. La fiche naît vide aujourd'hui ; manquent le lien fiche ↔ ordres sources et un format découpable |

**Recommandation** : le fil **6 → 7 → 9** (résolution → connaissance) a démarré
par la tranche 6, qui est faite. Les tranches **7** (vidéo) et **9** (fiche de
connaissance depuis les résolutions) restent ouvertes et sont désormais
débloquées.

## Addendum — le contrat d'étiquetage v2

Livré après la rédaction initiale de ce document. `POST
/repair-orders/:id/resolve` accepte désormais une **décision explicite**
(`TRUE_FAULT` / `FALSE_ALARM`) plutôt qu'un `feedbackType` brut, avec des
vocabulaires fermés validés par Joi et une bijection
`decision × falseAlarmReason → FeedbackType` qui préserve la lisibilité des
lignes historiques.

Trois effets qui touchent l'escalade :

- **`resolvedByUserId` vient du jeton**, jamais du corps. Celui qui répare n'est
  pas toujours celui qui a accepté — relève d'équipe, renfort, reprise.
- **L'étiquette est reportée sur la `ValidationRequest`** du même `eventId`, et
  `repairOrderId` est enfin écrit. La colonne existait, était `@unique`, et
  n'avait jamais été renseignée.
- **Les verdicts contradictoires sont persistés** (`labelConflict`), plus
  seulement journalisés.

Détail complet dans [validation-requests.md](validation-requests.md) § 4b et § 5.

Voir aussi : [escalation.md](escalation.md) ·
[validation-requests.md](validation-requests.md) ·
[ml-readiness-review-2026-08-04.md](ml-readiness-review-2026-08-04.md)
