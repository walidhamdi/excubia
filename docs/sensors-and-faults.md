# Capteurs, seuils et épisodes de panne

## Seuils — source de vérité dupliquée

`sensor-thresholds.ts` existe **dans les deux projets** (serveur et
simulateur), volontairement : ils sont autonomes, sans paquet partagé. Les
valeurs **doivent** rester identiques — l'indicateur du simulateur ne vaut que
s'il prédit exactement le comportement d'Excubia.

| Capteur | Normal | Déclenche | Conséquence |
|---|---|---|---|
| `current` (rms A) | < 5 → `RUNNING` | **≥ 9** → `OVERCURRENT` | machine `ERROR` + ordre **CRITICAL** |
| `vibration` (score 0–1) | ≤ 0.5 | **> 0.8** → `ANOMALY` | ordre **HIGH** (statut machine inchangé) |
| `tower` (0–100) | ≤ 33 vert | **> 66** rouge | machine `ERROR` + ordre |
| `vision` | *silencieux* | toute publication | ordre **CRITICAL** + fiche de connaissance |
| `temperature`, `pressure` | — | **jamais** | enregistré, aucune alerte |

Palier intermédiaire : `current` 5–9 → `PEAK` (enregistré, pas d'alerte) ;
`vibration` 0.5–0.8 → `WARNING`.

## Un ordre par ÉPISODE, pas par lecture ni par machine

`FaultEpisodeRegistry` suit l'état par couple **(machine, métrique)** :

```
NORMAL → EN_PANNE   → ouvre un ordre
EN_PANNE (suite)    → rien
EN_PANNE → NORMAL   → ferme l'épisode
```

Deux erreurs symétriques évitées :
- **un ordre par lecture** : un défaut de 30 s échantillonné à 2 s en produirait
  quinze pour un seul incident ;
- **un ordre par machine tant qu'il est ouvert** : la deuxième panne de la
  journée disparaissait — on ne supprimait pas du bruit, on perdait un fait.

**Anti-rebond de 30 s** : une métrique qui repasse sous le seuil puis le
refranchit dans cette fenêtre poursuit le *même* épisode.

## Trois verrous qui annulent la création d'ordre

Dans cet ordre, dans `createAutoTicket()` :

1. **`learningMode === 'SHADOW'`** — une machine neuve observe sans jamais créer
   d'ordre. C'est la cause n°1 de « rien ne se passe ».
2. **`sleepMode`** — maintenance déclarée, événements ignorés.
3. **Aucune politique d'escalade ne couvre la machine** — `findMatchingRule()`
   rend `null`, la création est **refusée** (`logger.error`, `return null`) et
   l'API renvoie un 400 nommant la machine.

Le troisième est le plus récent, et le plus surprenant à l'usage. Il a été
précédé d'un `WARN` pendant un lot entier, le temps que l'encart **Réglages ·
Escalade → machines sans politique** soit lu et le parc converti ; au moment de
la bascule, **0 machine émettrice sans politique**. Voir
[escalation.md](escalation.md) § Machines sans politique.

> **L'`Event` est écrit AVANT le point de refus.** Les trois verrous
> n'empêchent que l'*ordre* — la télémétrie et la trace de la panne survivent
> intactes. Un verrou qui ferait disparaître la mesure détruirait la donnée
> d'apprentissage en même temps que le dérangement.

## Le modèle comme second détecteur (`ML_SCORING_MODE`)

Le scoring ML tourne en parallèle du détecteur à seuils, sur le courant
uniquement. Ce que le drapeau `alert` déclenche dépend d'une seule variable :

| `ML_SCORING_MODE` | Effet |
|---|---|
| `shadow` (défaut) | le score est écrit dans `MlWindowScore`, **aucun ordre** |
| `active` | un front montant **ouvre un ordre** `HIGH`, `errorCode = ML_ANOMALY_CURRENT` |

La bascule est une décision d'exploitation, pas un changement de code. Sans
`ML_SCORING_ENABLED=true`, le mode n'a aucun effet.

### Le modèle a sa propre métrique d'épisode

Les épisodes du modèle sont enregistrés sous la clé **`ML_CURRENT`**, jamais
sous `CURRENT`. Partager la clé ferait que l'épisode du modèle et l'épisode
« 9 A dépassés » se masqueraient mutuellement, alors que tout l'intérêt est de
pouvoir les *comparer*. Le modèle hérite donc du même anti-rebond de 30 s, et
ses épisodes comptent dans la catégorie `ERROR` de la ligne de temps — ce qui
préserve l'invariant « la ligne de temps ne contredit jamais les ordres ».

**Plancher de ~90 s entre deux ordres ML.** Les fenêtres durent 60 s et
glissent de 10 s (83 % de recouvrement) : l'épisode ne se referme qu'une fois
les fenêtres passées au-delà du défaut, soit ~60 s après sa fin, et les 30 s
d'anti-rebond s'ajoutent par-dessus.

### Précédence : le seuil gagne

Si le détecteur à seuils était en panne sur `CURRENT` **à un moment couvert par
la fenêtre jugée**, l'ordre ML est supprimé et la confirmation est journalisée.

La question porte sur la *durée* de la fenêtre, pas sur l'instant du verdict
(`FaultEpisodeRegistry.wasFaultedSince`), et l'écart est structurel : le seuil
tranche sur une trame (~2 s), le modèle sur une fenêtre de 60 s qu'il faut
d'abord finir de remplir. Sur un surcourant de 50 s, l'épisode `CURRENT` est
déjà **clos** quand le modèle parle — un test « est-ce en panne maintenant »
ouvrirait un second ordre pour la même panne.

La portée est volontairement limitée à `CURRENT` : une tour rouge sans rapport
ne doit pas faire taire le modèle.

### Reconnaître un ordre créé par le modèle

Aucune colonne `source` n'a été ajoutée — l'événement porte déjà la provenance :

| Signal | Où |
|---|---|
| `Event.sensorType = 'ML_CURRENT'` | l'événement dédié de l'ordre |
| `errorCode = 'ML_ANOMALY_CURRENT'` | l'ordre (alimente aussi la base de connaissances) |
| score, seuil, version du modèle, bornes de fenêtre | `Event.data` |

L'événement est **dédié** et non partagé avec le relevé capteur : `RepairOrder.eventId`
est `@unique`, donc réutiliser le relevé entrerait en collision dès que le seuil
a ouvert un ordre sur la même trame.

### Ce que le modèle ne rattrape pas

Il **ne voit pas les capteurs bloqués** — 0 détection sur 17 cas mesurés. Le
seuil et la sonde de vie restent la seule couverture de ce défaut. Le modèle
est structurellement plus *lent* que le seuil (~60 s de fenêtre). Les trois
verrous ci-dessus s'appliquent à l'identique : `createAutoTicket()` est réutilisé
tel quel.

## Ce que l'épisode déclenche d'autre

L'ouverture d'un épisode crée aussi une **`ValidationRequest`** — la question
posée au technicien qui produira l'étiquette. Elle naît à l'ouverture, son
`windowEnd` se remplit à la fermeture, et elle survit à l'expiration de l'ordre.
Voir [validation-requests.md](validation-requests.md).

Les mêmes exclusions s'appliquent : `SHADOW` et `sleepMode` ne produisent
**aucune étiquette**. C'est un angle mort assumé — de vraies pannes filtrées
sans laisser de trace exploitable.

Depuis le lot « temps d'arrêt », l'épisode alimente aussi la **ligne de temps des
états** : la catégorie `ERROR` d'une machine est *définie* par « au moins une
métrique a un épisode ouvert », donc elle hérite de l'anti-rebond de 30 s
ci-dessus. Conséquence utile : la ligne de temps ne peut jamais contredire les
ordres de réparation, les deux sortant du même registre. Voir
[machine-downtime.md](machine-downtime.md).
