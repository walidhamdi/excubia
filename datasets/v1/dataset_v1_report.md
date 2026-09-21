# Rapport de construction — jeu Isolation Forest v1

Construit le 2026-08-10, révisé après audit pré-entraînement.
Extraction **en lecture seule** des deux bases. Contrat technique complet :
[README.md](README.md).

---

## Source

| | |
|---|---|
| Relevés `Event` (CURRENT + VIBRATION) | **293 058** |
| Machines | MA-SK-02, MA-SK-01, KO-WH-01 |
| Période | 6 août 13:26 → 10 août 17:38 UTC |
| Borne d'extraction | `ts ≤ 1786383535.443` |
| Cadence médiane | 2,00 s |
| Trous > 5 s | 95 (le plus long : 28,1 h) |
| Épisodes de faute injectée | 8 |

Horodatage : `Event.data.timestamp`, jamais `createdAt` — l'écart
ingestion − émission atteint 136,5 s.

---

## Fenêtrage

60 s · pas 10 s · minimum 25 points sur 30 attendus · aucune interpolation.

| | |
|---|---|
| Fenêtres candidates | 100 831 |
| **Fenêtres valides** | **58 332** |
| Rejet — moins de 25 points | 42 441 |
| Rejet — trou > 5 s traversé | 58 |

~42 161 des 42 441 rejets tombent *à l'intérieur* d'un trou de télémétrie, dont
l'interruption de 28,1 h des 7–10 août. Ce n'est pas un défaut de qualité.

---

## Populations d'évaluation

Cinq classes mutuellement exclusives, portées par la colonne `eval_class`.

| `eval_class` | n | |
|---|---:|---|
| `REAL_FAULT` | 107 | `target` 71 · `spike` 36 |
| `DROPOUT` | 6 | panne de télémétrie, pas du processus |
| `UNTRACKED` | 1 452 | campagnes du 7 août antérieures à la table d'épisodes |
| `IN_GUARD` | 16 | sillage ≤ 20 s après une fin d'épisode |
| `VERIFIED_NORMAL` | **56 751** | la seule référence admissible |
| **Total** | **58 332** | |

| | |
|---|---|
| **Entraînement** (MA-SK-01 + KO-WH-01, NORMAL vérifié) | **26 092** |
| **Évaluation** (toutes fenêtres valides) | **58 332** |

### Ce que la révision post-audit a corrigé

`eval_set` fusionnait auparavant trois populations sous `is_fault = False` :
56 751 fenêtres vérifiables, 1 452 issues de campagnes non tracées et 16 de
sillage. Les flags `untracked` et `in_guard`, calculés par le build mais non
persistés, sont désormais dans le fichier.

L'enjeu n'était pas cosmétique : **la fenêtre la plus anormale de tout le jeu
(41,3 σ) appartient à la plage non tracée** et était étiquetée normale. Un modèle
correct l'aurait signalée, et elle aurait été comptée comme fausse alarme.

Preuve numérique de la correction — l'écart entre la baseline enregistrée et une
moyenne recalculée sur le NORMAL d'`eval_set` valait **0,0106** avant ; il vaut
**0,000000** maintenant. Les deux définitions du normal coïncident enfin.

---

## Baselines figées

| Machine | Capteur | mean | std | fenêtres | relevés source |
|---|---|---|---|---|---|
| MA-SK-01 | CURRENT | 3,00443 | 0,19641 | 8 694 | 260 533 |
| MA-SK-01 | VIBRATION | 0,19898 | 0,03350 | 8 694 | 260 533 |
| KO-WH-01 | CURRENT | 3,00219 | 0,19799 | 8 704 | 260 827 |
| MA-SK-02 | CURRENT | 3,00534 | 0,20600 | 15 334 | 459 435 |
| MA-SK-02 | VIBRATION | 0,19888 | 0,03348 | 15 325 | 459 171 |

Calculées sur le NORMAL vérifié seul, **jamais recalculées à l'inférence**. Les
trois moyennes CURRENT s'accordent à 0,3 % et les deux VIBRATION à 0,05 % : les
machines sont bien issues du même processus nominal.

---

## Features

Huit colonnes, `float64`, 0 manquante et 0 infinie. Statistiques sur les 58 332
fenêtres d'évaluation :

| Feature | min | max | mean | std |
|---|---|---|---|---|
| `mean` | 0,06173 | 11,69311 | 1,81951 | 1,41809 |
| `std` | 0,01308 | 4,05896 | 0,14517 | 0,14849 |
| `min` | 0,00000 | 8,25112 | 1,55084 | 1,23627 |
| `max` | 0,11264 | 13,77578 | 2,08866 | 1,61476 |
| `range` | 0,04887 | 11,02871 | 0,53782 | 0,48485 |
| `slope` | −0,20046 | 0,22103 | 0,00000 | 0,00837 |
| `deviation` | −4,21761 | 42,17330 | 0,05097 | 1,49347 |
| `delta_lag1` | −1,68294 | 1,81903 | 0,00001 | 0,07049 |

`slope` centrée sur 0 et `delta_lag1` sur ~0 : cohérent avec un signal
stationnaire. `deviation` monte à 42 σ — ce sont les fenêtres de panne, et c'est
ce que le modèle devra isoler.

La sélection passe obligatoirement par `features.feature_matrix()`, qui refuse
toute colonne hors `FEATURE_COLUMNS`. Le fichier contient trois autres colonnes
numériques (`windowStart`, `windowEnd`, `n_points`) qui passeraient en silence
dans un `fit()` naïf.

---

## Vérité terrain

| Épisode | Capteur | Mode | Début UTC | Durée | Fenêtres |
|---|---|---|---|---|---|
| `c2574d49` | CURRENT | target | 08-07 22:27:28 | 60,0 s | 10 |
| `3cfe6006` | CURRENT | target | 08-10 13:54:11 | 60,1 s | 10 |
| `1c16402e` | CURRENT | target | 08-10 14:21:55 | 60,1 s | 12 |
| `da333fba` | CURRENT | target | 08-10 15:33:43 | 60,0 s | 12 |
| `f2f4f5f1` | CURRENT | target | 08-10 15:48:09 | 60,0 s | 12 |
| `59984209` | VIBRATION | target | 08-10 16:21:18 | 86,5 s | 15 |
| `020911e8` | VIBRATION | dropout | 08-10 17:09:08 | 120,1 s | 6 |
| `9c3f8a71` | VIBRATION | spike | 08-10 17:14:56 | 300,1 s | 36 |

Les 8 comptages sont recalculés par `validate.py` depuis le SQLite et retombent
exactement sur les `episodeId` persistés.

---

## Audit de fuite

Les huit features ne dépendent que de `data.value` / `data.anomaly_score` et de
`data.timestamp`. Aucune ne lit `Event.state`, `Event.priority`,
`Machine.status`, `machineRegime`, `ValidationRequest`, `RepairOrder`, ni la
configuration du simulateur (`faultValue`, `baselineMax`, `noise`, `phi`, `seed`).

`training_features.parquet` **ne contient ni étiquette, ni `episodeId`, ni
`faultMode`, ni `eval_class`**.

Séparation train/évaluation garantie deux fois : les machines d'entraînement
n'ont jamais porté d'épisode injecté, **et** elles cessent d'émettre le 7 août à
16:03, avant les 8 épisodes.

---

## Reproductibilité

`build.py`, `features.py`, `validate.py` et les trois requêtes vivent dans ce
dossier. Une reconstruction complète depuis les bases régénère
`training_features.parquet` et `baseline.json` **octet pour octet** :

```
003fd571bb025810  training_features.parquet
4648886b54abcd26  baseline.json
```

Ce qui rend la chose possible est la borne `TS_CUTOFF` : sans elle, le simulateur
publiant en continu, une extraction rejouée renverrait davantage de lignes.

---

## Limites

**VIBRATION n'est pas comparable à CURRENT.** `data.anomaly_score` est déjà la
sortie d'un modèle embarqué dont ni la version ni le seuil ne sont enregistrés
côté serveur. Et VIBRATION ne dispose que d'**une** machine d'entraînement contre
deux pour CURRENT.

**Le sillage dépasse la garde.** 20 s valent une constante de temps AR(1), qui
laisse ~37 % de l'excursion. Il reste 127 fenêtres `VERIFIED_NORMAL` entre +20 s
et +180 s d'une fin d'épisode, jusqu'à 5,47 σ, contre 4,22 σ sur le reste. La
colonne `sec_since_episode_end` permet d'élargir la garde à l'évaluation sans
reconstruire ; l'élargir à l'entraînement demanderait un v2.

**`eval_set` est un sur-ensemble du train** — 44,7 % de recouvrement. Tout taux
de fausses alarmes doit être calculé sur MA-SK-02 seule.

**7 épisodes de panne machine.** IC sur le rappel de l'ordre de ±30 %, encore
élargi par les 83 % de recouvrement entre fenêtres. Aucun chiffre issu de ce jeu
ne doit être présenté comme statistiquement solide. v1 établit un protocole, il
ne démontre pas une performance.
