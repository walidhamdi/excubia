# Demandes de validation — router une question au bon technicien

Un modèle d'apprentissage a besoin d'**étiquettes** : « ce pic de courant à
14h02 était-il une vraie panne ? ». Seul le technicien qui était devant la
machine le sait — et il ne le sait pas longtemps.

Ce document décrit comment la question part, à qui, par quels canaux, et
comment sa réponse est conservée **avec la fenêtre capteurs qu'elle qualifie**.

---

## 1. Routage — `MachineTechnician`, pas la diffusion

```
   épisode de panne ouvert (FaultEpisodeRegistry)
             │
             ▼
   ValidationRequest  ──┬──►  MachineTechnician  ──►  techniciens ASSIGNÉS
                        │                              (reason: assigned)
                        └──►  aucun assigné ?      ──►  comptes portant
                             escalatedToAdmin=true      `machine:assign-technician`
                                                        (reason: admin-fallback)
```

Les destinataires viennent de **`MachineTechnician`** — le binding existant.
C'est la seule table qui sait qui est réellement devant cette machine.

**Pourquoi pas une diffusion à toute la société** : chacun recevrait des
questions sur des machines qu'il ne voit pas. Une question qu'on ne peut pas
trancher, on l'ignore ; trois questions ignorées et plus personne n'ouvre la
file. Le routage n'est pas une optimisation, c'est ce qui garde la file
crédible.

### Fallback — machine sans technicien assigné

La demande est **créée quand même**, marquée `escalatedToAdmin = true`, et
adressée aux comptes de la société qui portent **`machine:assign-technician`**.

Trois décisions dans cette phrase :

- **Créée, pas supprimée** — la supprimer perdrait le fait. On sait qu'il s'est
  passé quelque chose ; on ignore seulement à qui demander.
- **Adressée, pas laissée orpheline** — une demande sans destinataire est
  invisible, donc morte.
- **Ciblée par PERMISSION, pas par nom de rôle** — depuis [RBAC v2](rbac.md), un
  rôle personnalisé « Chef d'atelier » peut porter `machine:assign-technician`.
  Filtrer sur `role = 'CLIENT_ADMIN'` l'aurait manqué.

Le drapeau permet en plus de **mesurer combien de machines n'ont personne** —
c'est le vrai problème à corriger.

---

## 2. La file `PENDING` en base **est** la source de vérité

```
GET /validation-requests?assignedToMe&pending
```

Appelée à **chaque ouverture** de l'application mobile. C'est elle qui rend
vraie la promesse « la demande est déjà là » : le téléphone a pu dormir, la
notification a pu être refusée, l'application a pu être tuée — la question est
encore ici.

> **Le push n'est pas le canal de vérité.** S'il l'était, une notification
> perdue effacerait silencieusement une question — et on ne saurait même pas
> laquelle. Le push est un **rappel**.

Double filtre côté serveur, tous deux nécessaires :

| Filtre | Rôle |
|---|---|
| `companyId` | isolation tenant |
| `targets.some(userId)` | assignation |

Le second suffirait en théorie — on ne cible que des membres de la société. Il
est doublé parce que « en théorie » a déjà échoué trois fois sur ce projet : un
filtre qui dépend d'un invariant tenu ailleurs est un filtre qu'on perdra le
jour où l'invariant bougera.

Sans `assignedToMe`, la même route sert la vue **société** (dashboard) et exige
`validation:read-all` : voir les questions posées aux autres n'est pas la même
chose que voir les siennes.

### La file ne montre que ce qu'elle seule peut traiter

Un troisième filtre s'applique depuis le lot v2 :

```ts
OR: [{ eventId: null }, { event: { is: { ticket: { is: null } } } }]
```

Une demande dont l'événement porte **déjà un ordre de réparation** disparaît de
la file. Elle sera étiquetée par l'**intervention** (§ 4b) : décision explicite,
nature, action, rattachement à l'ordre. La montrer ici pousserait le technicien
vers le chemin v1 — un tap, aucune nature, aucune action — pour une question
qu'il va de toute façon trancher en ouvrant son ticket. Deux étiquettes de
qualités différentes finiraient mélangées dans la même colonne.

**Filtre, pas suppression.** La ligne existe toujours, reste répondable par
l'API, et réapparaît dans `findAllForCompany` pour le dashboard. Ce qui
disparaît, c'est la *sollicitation*.

Le lien passe par `eventId` et non `repairOrderId` : cette dernière n'est écrite
**qu'au moment de l'étiquetage**, donc nulle tant que la question est en
attente — exactement le moment où le filtre doit mordre. Le `OR` est nécessaire :
un filtre de relation sur `event` exclurait les lignes à `eventId` nul, qui sont
précisément les demandes légitimes de la file.

---

## 3. Deux canaux de livraison, un seul événement

| Canal | Porte quand | Rôle |
|---|---|---|
| **WebSocket** `validation:new` | l'app est ouverte | affichage immédiat |
| **Push** (Expo) | l'app est fermée | rappel |
| **`GET …?assignedToMe&pending`** | à chaque ouverture | **vérité** |

L'émission WS passe par la **room société** — le cloisonnement reste celui du
[lot de durcissement](securite.md). Le ciblage par technicien voyage dans
`targetUserIds` et s'applique côté client : c'est un **confort d'affichage, pas
une protection**. La protection est à la lecture de la file.

Le mobile réagit à `connect` en **rechargeant** : une reconnexion signifie
qu'on a pu manquer des événements.

### Push — aucune dépendance ajoutée

`expo-server-sdk` n'est **pas** installé : l'API push d'Expo est un simple POST
JSON sur `exp.host`. Le SDK n'apporte que du regroupement par lots et de la
validation de format — trente lignes contre une dépendance à suivre. Côté
mobile, `expo-notifications` était **déjà** une dépendance du projet.

> **État actuel : `PushService.tokensFor()` renvoie une liste vide.**
> L'enregistrement des appareils (colonne `User.pushToken` + endpoint) est un
> lot à part. La méthode est donc un **no-op visible** — elle journalise ce
> qu'elle aurait envoyé — et non un stub silencieux. La chaîne se teste de bout
> en bout, et l'absence se voit.
>
> Ceci n'empêche rien : la file en base garantit la livraison. Le push ne fait
> qu'éviter l'attente.

---

## 4. Répondre depuis la file (v1)

> **Deux chemins d'étiquetage coexistent.** Celui-ci — un tap dans la file — ne
> sert plus que les demandes **sans ordre de réparation** (arrêts, `STOP_REASON`).
> Dès qu'un ordre existe, l'étiquette passe par l'**intervention** (§ 4b), qui
> est le chemin canonique. Le filtre de la file (§ 2) fait respecter la
> séparation.

Écran **« À valider »**, accessible depuis la liste des tickets — le bouton
n'apparaît **que** s'il y a des questions (un bouton toujours présent finit par
ne plus être lu).

```
┌────────────────────────────────────────────┐
│ MA-SK-02   MA-SK-02-A   • Zone R           │
│ ⚡ Courant   il y a 3 min  • toujours en cours│
│                                             │
│ Cette panne était-elle réelle ?             │
│  ┌──────────────────┐ ┌───────────────────┐│
│  │ ⚠️ Vraie panne   │ │ ✅ Fausse alerte  ││
│  └──────────────────┘ └───────────────────┘│
└────────────────────────────────────────────┘
```

**Une réponse = un geste.** Le technicien a les mains sales, il est debout
devant une machine : pas de formulaire, pas d'écran de confirmation. Deux gros
boutons (quatre pour `STOP_REASON`), cibles tactiles généreuses — on répond
avec des gants.

**Langage d'atelier.** Le libellé de la question vient du serveur ; le mobile
n'affiche aucun code. « Cette panne était-elle réelle ? », pas « Confirmer le
label FAULT_REAL ».

Retrait **optimiste** de la file — le geste doit paraître instantané sur un
réseau d'atelier. En cas d'échec, rechargement : la question revient si elle est
toujours là.

### N'importe quel destinataire répond pour tous

Deux techniciens assignés à la même machine ont vu **le même fait**. Faire
répondre les deux transformerait une question en corvée. La demande quitte donc
la file de chacun (`validation:answered` sur le socket).

---

## 4b. Le second chemin — l'étiquetage par l'intervention (v2)

C'est aujourd'hui le **chemin canonique** pour toute demande adossée à un ordre
de réparation. Il ne vit pas dans `ValidationRequestsService` mais dans
`RepairOrdersService.labelValidationWindow()`, appelé par `POST
/repair-orders/:id/resolve`.

```
technicien accepte l'ordre  →  POST /repair-orders/:id/accept
        │                       (prise ATOMIQUE, 409 si déjà pris)
        ▼
il répare, puis résout      →  POST /repair-orders/:id/resolve
        │                       decision + vocabulaires fermés
        ▼
labelValidationWindow()     →  reporte l'étiquette sur la ValidationRequest
                               du MÊME eventId, et lie repairOrderId
```

### Ce que le formulaire exige

| Branche | Obligatoire | Optionnel (comblé par le serveur) |
|---|---|---|
| `TRUE_FAULT` | `actionTaken`, `faultType` | `component`, `rootCause` → `Unknown` |
| `FALSE_ALARM` | `falseAlarmReason` | — ; les champs panne sont **interdits** (`Joi.forbidden()`) |

**Aucune réponse n'est pré-cochée.** L'écran précédent initialisait
`feedbackType: 'TRUE_POSITIVE'` : le formulaire arrivait avec « vraie panne »
déjà sélectionné. Une réponse pré-remplie n'est pas une réponse — elle biaise la
distribution vers la classe positive, et c'est exactement le biais qu'on ne peut
plus détecter après coup.

**Un écran de confirmation** précède l'envoi, récapitulant les valeurs
retenues. C'est le seul geste du terrain qui produit une donnée irréversible.

### `Unknown` et `NotApplicable` — jamais `null`

Les vocabulaires vivent dans `apps/excubia-server/src/common/vocabularies.ts`,
qui fait foi ; le mobile en recopie une image dans
`src/constants/labeling.constants.ts` et une valeur hors liste est **refusée
(400)**, jamais rangée telle quelle.

Un `null` ne disait pas laquelle des deux choses il signifiait :

| Valeur | Sens |
|---|---|
| `Unknown` | le technicien a regardé et **ne peut pas trancher** |
| `NotApplicable` | la question **ne se pose pas** — posé par le serveur sur une fausse alerte, jamais proposé au technicien |

Pour un entraînement, la première est une **observation** et la seconde une
**donnée manquante**. Les confondre revient à inventer des étiquettes.

### Le contexte de détection, affiché au technicien

`GET /repair-orders/:id` attache un bloc `detection` — métrique, bande du
classifieur, fenêtre, régime machine, et les **seuils** issus de
`sensor-thresholds.ts`. Juger une mesure sans connaître le seuil, c'est juger de
mémoire ; une étiquette posée de mémoire vaut moins qu'un champ vide, parce
qu'elle a l'air d'une donnée.

Le mobile distingue trois états, et c'est nécessaire : `detection` **absente**
(contexte inconnu → envoi bloqué), `detection: null` (**confirmée absente** —
`SHADOW` ou `sleepMode` → envoi autorisé), ou présente.

---

## 5. La donnée précieuse — le lien réponse ↔ fenêtre ↔ machine

### Contexte figé à la création

| Colonne | Pourquoi elle existe |
|---|---|
| `machineId`, `metric` | de quoi on parle |
| `windowStart` | ouverture de l'épisode |
| `windowEnd` | fermeture — **null tant que la machine est en défaut** |
| `detectedEventType` | la **bande précise** du classifieur (`OVERCURRENT`, `ANOMALY`, `RED`, `ERROR`) — chaîne, pas enum : c'est un relevé fidèle, et les bandes bougent |
| `policyVersion` | version des **seuils** ayant classé — constante `v1` |
| `machineRegime` | régime lu à la création ; sans lui l'étiquette est ambiguë (une valeur figée = « normal » à l'arrêt, « panne » en marche) |
| `sensorId` | place réservée, nullable — aucune entité `Sensor` n'existe encore |
| `eventId`, `repairOrderId` | rattachement au relevé et à l'ordre |

Ces colonnes ne sont **jamais réécrites**. Le déclencheur
`validationRequest_freezeSnapshot_trg` le fait respecter **en base**, pas
seulement dans le service. Seule exception : `windowEnd`, écrit **une fois** à
la fermeture de l'épisode.

Une étiquette de mars et une étiquette de juin doivent décrire la même chose :
un contexte qui bouge lui retire son sens.

### La réponse

| Colonne | Contenu |
|---|---|
| `label` | **l'étiquette ML** — enum `ValidationLabel`, questions `FAULT_REAL` uniquement |
| `faultType` | enum `FaultType` : `BearingWear`, `OverCurrent`, `SensorFailure`, `PacketLoss`, `Unknown`, `NotApplicable` |
| `answer` | valeur libre bornée par le code ; pour `FAULT_REAL`, simple relais d'affichage le temps que le mobile bascule |
| `answeredByUserId`, `answeredAt` | qui, quand |
| `comment` | contexte libre — **n'est pas une étiquette**, jamais lu par un entraînement |

> `label` est ce que lit un entraînement. `answer` ne l'est plus.

### Traçabilité de l'étiquette

Deux chemins écrivent `label`, et ils ne produisent pas la même qualité. Sans
marqueur, les deux lignes seraient **indiscernables** après coup et un
entraînement mélangerait deux populations sans que rien ne le signale.

| Colonne | Rôle |
|---|---|
| `labelSource` | `queue` = `ValidationRequestsService.answer()` · `intervention` = `RepairOrdersService.labelValidationWindow()` · `null` sur les lignes antérieures — on n'invente pas leur provenance |
| `labelProtocolVersion` | `v1` = réponse pré-cochée, texte libre, contexte partiel · `v2` = décision explicite sans défaut, listes fermées, fenêtre affichée. Défaut `v1`, **correct par définition** pour l'existant : ces lignes ont été recueillies sous ce protocole, aucun backfill requis |
| `labelConflict` | les deux chemins ont produit des verdicts **contradictoires** sur la même fenêtre. L'étiquette d'origine est **conservée** ; le drapeau la signale |
| `conflictingFeedbackType` | le `FeedbackType` recomposé par l'intervention, celui qui contredit `label` — conservé pour arbitrer plus tard sur pièce |

Jusqu'ici la contradiction n'existait que dans un `logger.warn` — donc nulle
part pour une extraction. Une contradiction qu'on ne peut pas requêter entre
dans le jeu d'entraînement comme une étiquette ordinaire.

> À ne pas confondre : `policyVersion` versionne les **seuils du classifieur**,
> `labelProtocolVersion` versionne la **façon d'interroger l'humain**.

### Un seul épisode ouvert par (machine, métrique)

```sql
CREATE UNIQUE INDEX "ValidationRequest_open_episode_key"
  ON "ValidationRequest" ("machineId", "metric")
  WHERE "windowEnd" IS NULL AND "status" = 'PENDING';
```

La garantie en mémoire de `FaultEpisodeRegistry` saute à un redémarrage en plein
épisode : le registre repart de `NORMAL`, la lecture suivante renvoie `opened`,
et une **seconde** demande naîtrait pour le même épisode — gonflant les comptes
d'une classe avec des doublons fantômes.

Prisma ne sait pas déclarer d'index **partiel** : il vit dans le SQL de la
migration seul. Les anciennes versions de Prisma proposaient alors un
`DROP INDEX` à chaque `prisma migrate dev`, à retirer à la main. Avec Prisma
6.19.2 ce n'est plus le cas (vérifié le 2026-09-26, EXCUBIA-48), et un
garde-fou automatique le surveille : `npm run migrate:check` (inclus dans
`npm test`, donc dans la CI) échoue si une migration supprime cet index ou un
autre objet de `src/prisma/unmanaged-db-objects.ts`.

**Une étiquette sans fenêtre ne vaut rien** : « c'était une fausse alerte » ne
dit rien si on ignore de quelles mesures on parle — voir
[ml-readiness-review](ml-readiness-review-2026-08-04.md), exigence n°3.

`windowEnd` se remplit quand l'épisode se termine, **sans fermer la question** :
la machine est repartie, mais on ignore toujours si la panne était réelle — et
c'est justement ce qu'on demande.

---

## 6. Expiration — 72 h

Au-delà, la demande passe `EXPIRED`. Une réponse donnée six semaines après les
faits n'est pas une réponse, c'est une reconstruction.

Les lignes sont **conservées, pas supprimées** : « personne n'a répondu » est
une information — elle dit quelles machines n'ont pas d'interlocuteur et combien
d'étiquettes on perd. Les effacer donnerait l'illusion d'un système qui répond
toujours.

---

## 7. Ce qui ne produit pas de demande

`SHADOW` et `sleepMode` sont exclus, pour la même raison qu'aucun ordre n'y est
créé : on ne dérange pas un technicien pour une machine dont on sait qu'elle
n'est pas en service.

**Conséquence assumée** : ces périodes ne produisent **aucune étiquette**. C'est
le même angle mort que celui relevé dans la revue ML (§ D) — de vraies pannes
filtrées sans laisser de trace.

---

## 8. Permissions

| Clé | Qui l'a par défaut |
|---|---|
| `validation:read` | tous les rôles système sauf… aucun — **socle commun** |
| `validation:answer` | idem |
| `validation:read-all` | Admin usine, Super Admin |

Répondre est le geste du **terrain** : c'est le technicien devant la machine qui
sait, et lui seul. Ces deux permissions sont donc dans le socle commun, pas
réservées à un profil d'encadrement.

---

## 9. Limites connues

| | État |
|---|---|
| Enregistrement des appareils (push token) | **non fait** — `PushService.tokensFor()` renvoie `[]` |
| `STOP_REASON` | **livré.** Le déclencheur existe depuis le lot « temps d'arrêt » : un cron pose la question sur tout arrêt `IDLE` inexpliqué de plus de 10 min, avec la métrique dédiée `MACHINE_STATE`. Voir [machine-downtime.md](machine-downtime.md) § 4 |
| Vue dashboard des demandes | **livrée** (EXCUBIA-38) : page « Validations » (`/validations`). Vue société avec `validation:read-all` — désormais **exigée** par le serveur (403 sinon ; elle n'exigeait que `validation:read`, que tout rôle possède) —, sinon la file perso. Réponse depuis le web si l'on est destinataire ; mise à jour en direct par `validation:new` / `validation:answered` |
| Relance d'une demande sans réponse | non implémentée — elle expire silencieusement |
| Vocabulaires dupliqués serveur ↔ mobile | dette assumée : aucun paquet partagé dans ce dépôt. Le serveur fait foi et **refuse** (400) une valeur hors liste, donc une divergence casse la soumission au lieu de corrompre la colonne. Un `GET /vocabularies` la supprimerait — voie retenue, différée |
| Résidu historique dans `feedbackSubcategory` | deux lignes portent la valeur française « Applicateur », écrite avant les vocabulaires fermés. **Non réécrites** ; demanderont une correspondance à l'analyse |
| `PREVENTIVE` | reste membre de l'enum `FeedbackType` pour les lignes historiques ; **aucune ligne neuve ne le portera** — le contrat v2 ne propose que deux issues |

## 10. Ce que ce document ne couvre pas

L'**équilibre des classes**. À ce jour, toutes les étiquettes répondues portent
`REAL_FAULT` ; aucune `FALSE_ALARM`. Le fait est réel et il conditionne tout
usage supervisé — il est traité dans les revues ML, pas ici.

Voir aussi : [rbac.md](rbac.md) · [securite.md](securite.md) ·
[ml-readiness-review-2026-08-04.md](ml-readiness-review-2026-08-04.md)
