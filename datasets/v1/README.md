# Jeu de données Isolation Forest — **v1**

Jeu figé, reconstructible à l'identique. Il sert à entraîner un premier détecteur
d'anomalie non supervisé sur la télémétrie Excubia, et à le comparer au détecteur
à seuils existant.

```bash
python3 -m venv .venv && . .venv/bin/activate
pip install -r requirements.txt
python3 build.py          # reconstruit les 3 fichiers de données
python3 validate.py       # 22 contrôles indépendants, code retour ≠ 0 si échec
```

`build.py --dry-run` extrait et calcule tout sans rien écrire.

---

## Pourquoi le code vit ici et pas dans `scripts/`

`scripts/` ne contient que de l'orchestration shell (`dev-up.sh`, `start-tunnel.sh`),
pas d'outillage data, et le dépôt n'a pas de `tools/` ni de workspace partagé.

Surtout, **v1 doit rester reconstructible après que le constructeur aura évolué.**
Un builder unique partagé entre versions signifie qu'au moment où v2 change la
taille de fenêtre ou la règle de garde, plus rien ne régénère v1. Le code vit donc
avec les données qu'il produit ; `v2/` recopiera ce dossier et divergera. La
duplication est le prix de la reproductibilité, et à cette échelle elle est
largement inférieure au coût d'un jeu de données qu'on ne sait plus refaire.

---

## Fichiers

| Fichier | Rôle |
|---|---|
| `build.py` | extraction + fenêtrage + features + écriture |
| `features.py` | **`FEATURE_COLUMNS` fait autorité** + `feature_matrix()`, seule porte vers un `fit()` |
| `validate.py` | validation indépendante, relit les parquet et la vérité terrain à la source |
| `queries/` | les 3 requêtes d'extraction, commentées |
| `training_features.parquet` | 26 092 fenêtres, **sans aucune étiquette** |
| `eval_set.parquet` | 58 332 fenêtres + vérité terrain + règles d'exclusion |
| `baseline.json` | 5 baselines figées (machine × capteur) |
| `dataset_metadata.json` | contrat lisible par machine |
| `dataset_v1_report.md` | rapport de construction |

---

## Sources

**Télémétrie** — PostgreSQL 16 / TimescaleDB, base `excubia`, table `Event`,
conteneur `excubia-postgres` (port 5432).

> L'hôte fait tourner **deux** conteneurs Postgres : `excubia-postgres` (5432) et
> `ytaimgr-postgres` (5433), sans rapport. `build.py` appelle `preflight()` avant
> toute lecture et **s'arrête** si la base atteinte ne s'appelle pas `excubia`.

**Vérité terrain** — SQLite du simulateur,
`apps/jetson-simulator/api/prisma/jetson-simulator.db`, table
`FaultInjectionEpisode`, ouvert en `mode=ro`. Écrite par le runner au moment où il
arme et désarme la faute : elle ne dépend d'aucune décision applicative, ce qui en
fait une référence utilisable.

Tout est en **lecture seule**. Aucune écriture n'est émise vers l'une ou l'autre base.

### Requêtes

| Fichier | Ce qu'il fait |
|---|---|
| `queries/01_jetson_machine_map.sql` | matricule jetson → `Machine.id` |
| `queries/02_events.sql` | télémétrie CURRENT + VIBRATION jusqu'à la borne |
| `queries/03_fault_episodes.sql` | épisodes de faute injectée terminés |

### Borne d'extraction — sans elle, rien n'est reproductible

```python
TS_CUTOFF = 1786383535.443   # 2026-08-10 17:38:55 UTC
```

Le simulateur publie en continu. Une extraction rejouée sans borne renvoie
davantage de lignes qu'à la construction de v1 : au moment de rédiger ce fichier,
la base contenait déjà 1 726 relevés de plus. La borne fige v1 sur son instant.

### Jointure épisode → machine

Le lien n'est **pas** un join direct : la table d'épisodes identifie la cible par
le matricule du **jetson**, et `Machine.matricule` est un identifiant *différent*
(MA-SK-02 porte `43d4f9a7…` côté Machine et `fdd47b82…` côté Jetson). Le seul
chemin autoritatif est `Jetson.matricule → JetsonAssignment → Machine.id`, filtré
sur `unboundAt IS NULL`. Un épisode dont le matricule ne se résout pas **arrête le
build** plutôt que d'être ignoré.

### Deux pièges de stockage côté SQLite

`sensorType` y est en **minuscules** (`current`) alors que `Event.sensorType` est
un enum en **majuscules**. Une comparaison naïve ne rapproche rien et renvoie
« zéro chevauchement » — un faux négatif parfaitement silencieux, qui donne
l'illusion d'une validation réussie. Il a fallu un audit pour l'attraper.

`startedAt` / `endedAt` sont des **entiers en millisecondes** (Prisma `DateTime`
sur SQLite). Comparés tels quels à `data.timestamp`, exprimé en secondes, les
épisodes atterrissent en 1970.

`build.py` normalise les deux une fois pour toutes.

### Horodatage

**`Event.data.timestamp`, jamais `createdAt`.** `createdAt` est l'heure
d'*ingestion* serveur ; l'écart mesuré avec l'heure d'émission atteint **136,5 s**,
soit davantage qu'un intervalle de publication. L'utiliser rangerait des relevés du
mauvais côté d'une frontière d'épisode.

### Signal par capteur

| Capteur | Champ lu | Nature |
|---|---|---|
| CURRENT | `data.value` | ampères, grandeur physique |
| VIBRATION | `data.anomaly_score` | **score déjà calculé par le boîtier** — voir limite plus bas |
| TOWER | *exclu* | état booléen, aucune grandeur scalaire |

**Aucun champ de décision n'est extrait** : ni `Event.state`, ni `Event.priority`,
ni `Machine.status`, ni `machineRegime`, ni rien de `ValidationRequest` /
`RepairOrder`. Ce sont les sorties du détecteur à seuils que le modèle est censé
dépasser — les lire serait circulaire. `features.py` refuse une source qui en
contient.

---

## Fenêtrage

| Paramètre | Valeur | Raison |
|---|---|---|
| `WINDOW` | 60 s | ~30 relevés à la cadence de 2 s |
| `STEP` | 10 s | recouvrement de 83 % |
| `MIN_PTS` | 25 | tolère 5 relevés manquants sur 30 |
| `GAP_MAX` | 5 s | au-delà, la continuité du processus est rompue |
| `GUARD` | 20 s | sillage exclu après la fin d'un épisode |

Aucune interpolation, jamais. Une fenêtre incomplète est rejetée, pas comblée.

Deux motifs de rejet : **42 441** fenêtres à moins de 25 points et **58** franchissant
un trou de plus de 5 s. Environ 42 161 des premières tombent *à l'intérieur* d'un
trou de télémétrie — dont une interruption de 28,1 h les 7–10 août. Ce n'est pas un
défaut de qualité : la fenêtre glissante traverse un intervalle non observé.

`GAP_MAX` existe parce que le signal est un AR(1) mean-reverting
(`next = μ + φ(prev − μ) + σε`, φ ≈ 0,9). Après un arrêt du runner, le processus
repart de sa moyenne ; enjamber ce trou fabriquerait une discontinuité artificielle.

---

## Features

Les huit colonnes, définies dans `features.py` et nulle part ailleurs :

| Feature | Définition |
|---|---|
| `mean` | moyenne du signal sur la fenêtre |
| `std` | écart-type, `ddof=1` |
| `min` / `max` | extrema |
| `range` | `max − min` |
| `slope` | pente d'un ajustement linéaire **sur les horodatages réels**, pas sur l'indice de ligne |
| `deviation` | `(mean − baseline.mean) / baseline.std` de la paire (machine, capteur) |
| `delta_lag1` | `mean` moins celle de la fenêtre précédente, **jamais à travers une frontière machine ou capteur** |

### Baselines

Une par couple (machine, capteur), calculée sur le **NORMAL vérifié seul**, puis
**figée** dans `baseline.json`. Jamais recalculée à l'inférence : une baseline qui
suit la dérive absorberait précisément ce qu'on cherche à détecter.

*Limite connue* — la baseline de MA-SK-02 est ajustée sur tout son NORMAL, y compris
postérieur aux épisodes. Pas de fuite d'étiquette (les épisodes en sont exclus), mais
une fuite de **statistique future** : en production, la baseline ne connaîtrait que le
passé. `deviation` est donc légèrement optimiste.

---

## Populations d'évaluation

`eval_set.parquet` porte `eval_class`, cinq valeurs **mutuellement exclusives**, par
ordre de précédence :

| `eval_class` | n | Signification |
|---|---:|---|
| `REAL_FAULT` | 107 | chevauche un épisode `target` / `drift` / `spike` |
| `DROPOUT` | 6 | chevauche un épisode `dropout` — panne de *télémétrie*, pas du processus |
| `UNTRACKED` | 1 452 | campagnes du 7 août antérieures à la table d'épisodes |
| `IN_GUARD` | 16 | sillage de relaxation, ≤ 20 s après une fin d'épisode |
| `VERIFIED_NORMAL` | 56 751 | ni l'un ni l'autre — **la seule référence admissible** |

La précédence compte : une fenêtre de panne est *aussi* `in_guard`, puisque la garde
englobe l'épisode. `REAL_FAULT` l'emporte.

**`UNTRACKED` et `IN_GUARD` ne sont pas du normal.** Les 1 452 premières
appartiennent à des campagnes dont on sait qu'elles contiennent des pannes sans
savoir lesquelles ; la fenêtre la plus anormale de tout le jeu (**41,3 σ**) est
là-dedans. Les traiter comme normales ferait compter de vraies anomalies comme de
fausses alarmes. Utiliser `features.verified_normal(df)`, pas `~is_fault`.

### Règles d'exclusion

```
in_guard   = chevauche [startedAt, endedAt + 20 s]
untracked  = machine MA-SK-02 ∧ fenêtre ∩ [7 août 12:00, 14:00] UTC
```

La garde est **asymétrique**, volontairement : un AR(1) n'anticipe pas, rien ne
contamine les fenêtres qui précèdent l'injection ; seule la relaxation contamine
celles qui la suivent.

`sec_since_episode_end` donne, par fenêtre, le délai depuis la fin de l'épisode
précédent (`NaN` s'il n'y en a pas). Il permet d'élargir la garde à l'évaluation
**sans reconstruire** : `df[df.sec_since_episode_end.fillna(1e9) > 60]`.

*Résidu mesuré* — 20 s vaut **une** constante de temps AR(1), qui laisse ~37 % de
l'excursion. Il reste **127** fenêtres `VERIFIED_NORMAL` entre +20 s et +180 s d'une
fin d'épisode, jusqu'à **5,47 σ**, contre **4,22 σ** sur le reste. Élargir `GUARD` à
60 s (3 constantes, ~5 % de résidu) demande un **v2** : cela changerait aussi les
données d'entraînement.

---

## Découpage train / évaluation

**Par machine, jamais aléatoire.**

```
train  KO-WH-01, MA-SK-01   6 août 13:26 → 7 août 16:03 UTC   26 092 fenêtres
eval   + MA-SK-02           6 août 13:26 → 10 août 17:38 UTC  58 332 fenêtres
```

Les deux machines d'entraînement n'ont **jamais** porté d'épisode injecté, et elles
cessent d'émettre le 7 août à 16:03 : **les 8 épisodes leur sont postérieurs**. La
séparation est donc doublement garantie, par machine *et* par antériorité.

Deux précautions à la mesure :

**`eval_set` est un sur-ensemble du train** — 26 092 fenêtres communes, soit 44,7 %.
Un taux de fausses alarmes calculé sur `eval_set` entier serait mesuré à 45 % sur les
données d'apprentissage. Le calculer sur **MA-SK-02 seule**.

**Rapporter CURRENT et VIBRATION séparément**, jamais agrégés.

---

## Utiliser le jeu

```python
from features import FEATURE_COLUMNS, feature_matrix, verified_normal

X = feature_matrix(pd.read_parquet("training_features.parquet"), label="train")
model.fit(X)          # X ne peut contenir que les 8 features, dans l'ordre
```

**Ne jamais passer un DataFrame à `fit()`.** Le fichier d'entraînement contient onze
colonnes numériques, dont trois qui ne sont pas des features : `windowStart`,
`windowEnd`, `n_points`. Les trois colonnes de métadonnées textuelles feraient
échouer `fit()` bruyamment, ce qui est le bon comportement ; **les trois numériques
passeraient en silence**. Et `windowStart` est un compteur monotone — Isolation
Forest isolerait les fenêtres les plus anciennes et les plus récentes du jeu, en
produisant des scores parfaitement crédibles et entièrement faux.

`feature_matrix()` vérifie la présence, l'ordre, le nombre, le type et la finitude,
refuse tout champ interdit, et imprime la forme exacte de la matrice avant
l'entraînement.

---

## Limites à ne pas perdre de vue

**VIBRATION n'est pas comparable à CURRENT.** `data.anomaly_score` est déjà la sortie
d'un modèle tournant sur le boîtier. Ni sa version ni son seuil ne sont enregistrés
côté serveur. On entraînerait donc sur le verdict d'un autre modèle, non auditable et
non reproductible. S'ajoute que VIBRATION ne dispose que d'**une** machine
d'entraînement (MA-SK-01) contre deux pour CURRENT : une performance plus faible
pourra être de la généralisation inter-machines plutôt que de la détection, et rien
dans ce jeu ne permet de distinguer les deux.

**7 épisodes de panne machine seulement.** L'intervalle de confiance sur le rappel est
de l'ordre de ±30 %. Avec φ ≈ 0,9 et 83 % de recouvrement entre fenêtres, la taille
d'échantillon effective est très inférieure au nombre de lignes. **Aucun chiffre issu
de ce jeu ne doit être présenté comme statistiquement solide.** v1 sert à établir un
protocole, pas à démontrer une performance.

---

## Dépendances

Voir `requirements.txt` — `pandas 3.0.5`, `numpy 2.5.2`, `pyarrow 25.0.1`, sur
Python 3.12.3. Les versions sont épinglées : le format Parquet et les arrondis
flottants suffisent à changer les octets produits.

Hors pip : `psql` 16 (atteint via `docker exec excubia-postgres`, surchargeable par
`EXCUBIA_PSQL`) et le module standard `sqlite3` — aucun binaire `sqlite3` requis.

L'environnement virtuel **ne doit pas être committé** ; `venv/` et `.venv/` sont déjà
couverts par le `.gitignore` racine.
