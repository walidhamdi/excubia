# Présence des boîtiers et état des machines

**Règle métier :** le boîtier *supervise* la machine. Tant qu'il parle, l'état
machine suit les lectures. Dès qu'il se tait, la machine passe `OFF` **et** le
boîtier passe hors ligne — ensemble.

## Seuil adaptatif — pourquoi pas une constante

Aucun seuil fixe ne convient au parc :

| Appareil | Cadence | Seuil calculé |
|---|---|---|
| boîtier simulé | 2 s | **5 s** (plancher) |
| vrai edge (firmware) | 30 s | **75 s** |
| jamais entendu | — | 75 s (prudent) |

`LivenessRegistry` mesure la cadence de **chaque** boîtier (moyenne mobile) et
tolère **2,5 intervalles**, entre 5 s et 120 s. À 5 s fixe, le vrai Jetson
serait éteint en permanence ; à 75 s fixe, le simulé mettrait plus d'une minute.

Registre **en mémoire** : après un redémarrage serveur, chaque appareil repart
au seuil prudent jusqu'à ce que deux trames aient été vues. On ne déclare
éteint que ce qu'on a vu vivre.

## Un seul balayage, une seule source

`LivenessService` — `@Cron('*/2 * * * * *')`. Sur transition vers le silence :
`JetsonHeartbeat.status = offline`, machine `OFF`, **un seul** push
`machine:update` portant les deux. La présence affichée se recalcule à la
lecture avec le **même** seuil, côté serveur (`withJetsonPresence`).

Le front ne recalcule rien : il lit `jetson.online`.

## Ce que le balayage NE fait PAS

- **Il ne clôt aucun ordre.** Le silence n'est pas un retour à la normale —
  c'est même le cas le plus courant : on coupe la machine *parce qu'elle est en
  panne*.
- **Il ne touche pas aux épisodes de panne.** Au retour, une lecture toujours
  hors seuil retombe dans l'épisode ouvert et ne crée pas un second ordre.
- **Il respecte `PLANNED_STOP` et `sleepMode`** : un arrêt déclaré n'est pas une
  extinction subie.

## Historique

Quatre définitions de « hors ligne » coexistaient et se contredisaient à
l'écran (75 s lecture, 75 s balayage, 5 s machines, 2 min en dur dans le front).
Elles ont été fondues dans `LivenessRegistry`.
