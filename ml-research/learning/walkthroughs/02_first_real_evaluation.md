# 02 — La première évaluation sur des données réelles

> Le document central. Tout le reste en découle.

Le manifeste du modèle livré le disait lui-même :

> *"The dataset is normal-only: no labels, no fault episodes, therefore **NO
> recall or precision figure exists for this model**."*

C'était vrai. Et pendant ce temps, `datasets/v1/eval_set.parquet` — 58 332
fenêtres de télémétrie **réelle**, avec vérité terrain — dormait dans le dépôt
sans que rien ne s'en serve.

## La commande

```bash
cd ml-research
uv run excubia-evaluate --dataset v1-real --sensor CURRENT \
    --model ../apps/excubia-ml/models/v2-current-20260825 \
    --baseline incumbent,abs-deviation,rolling-z,flatline
```

Elle commence par dire ce qu'elle mesure :

```
jeu        : v1-real / CURRENT
fenetrage  : datasets/v1/build.py — bord droit FERME, sans controle de bords, trie
train      : 17398 fenetres, machines ['KO-WH-01', 'MA-SK-01']
evaluation : 15390 fenetres, machines ['MA-SK-02']
             56 en panne, 15334 verifiees normales, 5 episodes
```

Cinq décisions sont déjà prises dans ces cinq lignes. Elles comptent plus que
le modèle.

---

## Décision 1 — pourquoi MA-SK-02 seulement

`eval_set.parquet` contient 58 332 lignes. On en garde 15 390. Pourquoi jeter
les trois quarts ?

Parce que **`eval_set` est un sur-ensemble de `training_features`** : 26 092 de
ses lignes ont servi à entraîner le modèle, soit **44,7 %**. Évaluer sur le
fichier entier mesurerait en bonne partie la mémoire du modèle.

MA-SK-02 n'a jamais été entraîné, à aucun palier. C'est la seule partie du
fichier qui pose la vraie question : *le normal d'une machine que la forêt n'a
jamais vue lui paraît-il normal ?*

Vérifiez-le vous-même — c'est un test du dépôt
(`tests/test_datasets_spec.py::test_v1_eval_is_a_superset_of_train`).

## Décision 2 — pourquoi `UNTRACKED` est exclu

`eval_class` répartit les fenêtres ainsi :

| classe | n | traitement |
|---|---|---|
| `VERIFIED_NORMAL` | 56 751 | **négatifs** |
| `UNTRACKED` | 1 452 | **exclues** |
| `REAL_FAULT` | 107 | **positifs** |
| `IN_GUARD` | 16 | exclues |
| `DROPOUT` | 6 | exclues |

`UNTRACKED` veut dire : *on sait qu'il s'y passe quelque chose, on ne sait pas
quoi.* La fenêtre la plus anormale de tout le jeu — 41,3 σ — est là-dedans.

Les compter comme négatifs fabriquerait des fausses alarmes à partir de
véritables anomalies : on punirait le détecteur d'avoir raison. Les compter
comme positifs serait inventer une étiquette. **Une donnée qu'on ne sait pas
étiqueter ne s'étiquette pas ; elle se met de côté, et on le dit.**

## Décision 3 — pourquoi 5 épisodes et non 7

v1 porte 7 épisodes. Mais 5 sont sur CURRENT et 2 sur VIBRATION. On n'évalue
jamais les deux capteurs ensemble : leurs échelles n'ont rien à voir (CURRENT
`mean` ≈ 3,0 A ; VIBRATION ≈ 0,199), et le modèle livré est un modèle CURRENT.

Le dénominateur du rappel par épisode est donc **5**. Pas 7.

## Décision 4 — un épisode détecté = une fenêtre au-dessus du seuil

Ce n'est pas une commodité de calcul, c'est la définition de la production.
`FaultEpisodeRegistry.observe()` rend `opened` **une seule fois** puis
`ongoing`. Une alerte par épisode fait exactement un ordre de réparation.

## Décision 5 — le seuil ne vient jamais de l'évaluation

Chaque détecteur est seuillé au quantile de **ses propres scores
d'entraînement**. Il n'existe aucune option pour le calculer sur l'évaluation :
l'absence de l'option *est* le protocole.

Deux exceptions, explicites dans le rapport :
- la règle en place a un seuil **natif** — 9 A, celui du produit ;
- un détecteur **binaire** se compare à 0,5.

---

## Le résultat

| Détecteur | seuil | PR-AUC | Épisodes | IC 95 % | Précision | Rappel | FP | recall@0FA |
|---|---|---|---|---|---|---|---|---|
| `incumbent-rule(CURRENT 9.0)` | 9,0 | **0,9826** | 5/5 | [0,62 – 1,00] | **1,000** | 0,9286 | **0** | **0,9643** |
| `iforest:v2` (seuil du manifeste) | 0,7017 | 0,9522 | 5/5 | [0,62 – 1,00] | **1,000** | 0,8214 | **0** | 0,9464 |
| `iforest:v2` (recalibrée sur réel) | 0,6106 | 0,9522 | 5/5 | [0,62 – 1,00] | 0,238 | 0,9643 | 173 | 0,9464 |
| `abs-deviation` | 2,59 | 0,9470 | 5/5 | [0,62 – 1,00] | 0,241 | 0,9643 | 170 | 0,9107 |
| `rolling-z` | 3,26 | 0,5424 | 5/5 | [0,62 – 1,00] | 0,236 | 0,6071 | 110 | 0,3929 |
| `flatline-rule` | 0,5 | 0,0036 | 0/5 | [0,00 – 0,38] | — | 0,0 | 66 | 0,0 |

**La règle d'une ligne gagne.** PR-AUC plus haut (0,9826 contre 0,9522), rappel
à zéro fausse alarme plus haut (0,9643 contre 0,9464), mêmes 5/5 épisodes,
mêmes zéro fausses alarmes.

Et v1 ne contient **aucune panne que la règle rate** : les cinq épisodes
culminent entre 11,3 et 13,8 A, en plein dans sa bande.

### Ce que ce résultat veut dire, et ce qu'il ne veut pas dire

Il ne dit pas « le ML ne sert à rien ici ». Il dit : **v1 ne peut pas départager
les deux.** Le cas d'usage documenté — une dérive d'usure plafonnant vers 7 A,
sous les 9 A, invisible à la règle — est réel. Il est aussi **synthétique** :
il vient de `EMPIRICAL_FINDINGS.md`, mesuré sur le simulateur.

La question « quel est notre rappel ? » devient donc une **spécification** :

> Le prochain jeu de données doit contenir des pannes **sous le seuil**, sinon
> le modèle n'est pas évaluable.

C'est plus utile qu'un chiffre.

---

## Le piège de mesure qu'il faut connaître

Scorer la règle sur `mean` au lieu de `max` :

| statistique de fenêtre | fenêtres de panne retrouvées |
|---|---|
| `max >= 9` | **52 / 56** |
| `mean >= 9` | 24 / 56 |

La règle du produit s'applique à **chaque lecture**, pas à la fenêtre : son
équivalent au grain de la fenêtre est donc `max`. Utiliser `mean` diviserait la
référence par deux et ferait gagner le modèle. Personne n'aurait triché ; le
résultat serait faux quand même.

**C'est le mode d'échec le plus courant d'une comparaison contre une
référence : on ne truque pas le modèle, on affaiblit ce à quoi on le compare.**

---

## Les trois corrections que le comptage naïf ne fait pas

### 1. Six fenêtres qui se recouvrent sont UNE alarme

À 60 s de fenêtre sur 10 s de pas, un défaut de 20 s allume jusqu'à six
fenêtres. Pour un opérateur, c'est une alarme.

Mesuré : **173 fenêtres alarmantes → 83 grappes.**

### 2. Les jours observés ne sont pas les jours du calendrier

```
covered_days = 1.775      calendar_days = 4.173
```

MA-SK-02 couvre 4,17 jours calendaires, dont 2,4 de trous — un seul de 28,1 h.
Rapporter les fausses alarmes à l'étendue calendaire les divise par 2,35 : on
annonce deux fois moins d'alarmes qu'il n'y en aura.

**46,77 grappes par machine-jour observé**, contre ~20 si on se trompe de
dénominateur.

### 3. 15 334 fenêtres ne sont pas 15 334 essais

83 % de recouvrement ⇒ **2 556 blocs indépendants**. L'autocorrélation de rang 1
de `mean` vaut 0,947. Un intervalle calculé sur 15 334 est 2,45 fois trop
étroit.

---

## ROC-AUC contre précision : le même modèle, deux verdicts

La forêt recalibrée :

```
roc_auc   = 0.9934        "excellent"
precision = 0.2379        une alerte sur quatre est vraie
```

Mêmes scores, même jeu. À 0,36 % de prévalence, les 173 fausses alarmes qui
détruisent la précision ne déplacent le taux de faux positifs que de 1,1 point
— invisible sur une courbe ROC dont l'axe va de 0 à 1.

**À prévalence faible, ROC-AUC mesure surtout la prévalence.** Le rapport
l'imprime quand même, étiqueté trompeur, parce que le voir à côté de 0,2379
l'apprend mieux qu'un paragraphe.

---

## L'intervalle de confiance qu'on ne peut pas omettre

Sur cinq épisodes, 5/5 donne un intervalle de Jeffreys de **[0,62 – 1,00]**.
Sur VIBRATION, 2/2 donne **[0,33 – 1,00]**.

« 100 % de rappel » et « entre 62 % et 100 % » décrivent la même mesure et ne
se présentent pas devant un client de la même façon.

`metrics.py` **lève une exception** plutôt que d'émettre un rappel par épisode
sans son intervalle. Ce n'est pas une convention de rédaction ; c'est du code.

---

## Exercice — calculez le taux de fausses alarmes de trois façons fausses

À partir de `reports/*/report.json` :

1. sur le fichier d'évaluation entier plutôt que sur MA-SK-02 ;
2. en jours calendaires plutôt qu'observés ;
3. par fenêtre plutôt que par grappe.

Vous obtiendrez trois chiffres différents, tous défendables à l'oral, tous
faux. Le troisième est le plus flatteur — c'est celui qu'on publie par accident.

**Question de maîtrise.** La forêt et `abs-deviation` ont presque le même
PR-AUC (0,9522 / 0,9470). Quelle colonne les sépare vraiment, et pourquoi
est-elle plus honnête que le PR-AUC ?

<details><summary>Réponse</summary>

`recall@0FA` — 0,9464 contre 0,9107. Elle est **sans seuil** : elle demande
« combien de pannes attrape-t-on sans jamais déranger personne ? », donc elle
ne récompense pas un détecteur pour un seuil bien choisi. Le PR-AUC agrège tous
les seuils, y compris ceux que personne ne déploierait.
</details>
