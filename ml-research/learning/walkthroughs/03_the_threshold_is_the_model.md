# 03 — Le seuil EST le modèle

Le résultat le plus contre-intuitif du projet tient en deux lignes du rapport :

```
iforest:v2-current-20260825                 seuil 0.701702   FP =   0   précision 1.000
iforest:v2-current-20260825 (recalibrée)    seuil 0.610592   FP = 173   précision 0.238
```

**Même modèle. Mêmes fenêtres. Mêmes scores.** Le fichier `.joblib` est
identique, octet pour octet. Seul le nombre auquel on compare les scores
change — et la précision passe de 1,000 à 0,238.

## Et le plus gênant

Le seuil qui donne **zéro fausse alarme sur des données réelles** est celui du
modèle **synthétique**, calculé sur des données qui n'ont jamais vu une usine.
Celui qu'on obtient en recalibrant proprement sur de la télémétrie réelle est
sept fois pire.

Avant de conclure quoi que ce soit : ce n'est pas de la compétence. C'est de la
chance, et le rapport permet de le montrer.

## Le mécanisme

Deux nombres suffisent, tous deux dans `report.json` :

```
normal_max   = 0.657974      le pire score d'une fenêtre saine réelle
fault_median = 0.725231      le score médian d'une fenêtre de panne réelle
```

Il existe donc un **intervalle vide entre 0,658 et 0,725** : aucun score n'y
tombe. N'importe quel seuil dans cet intervalle donne zéro fausse alarme.

- Le seuil du manifeste, **0,7017**, tombe dedans.
- Le seuil recalibré, **0,6106**, tombe *sous* `normal_max` — donc 173 fenêtres
  saines le franchissent.

Le seuil synthétique n'a pas été choisi pour tomber dans ce trou : le trou a
été mesuré après coup, sur des données que le modèle n'avait pas vues. C'est
une coïncidence favorable, pas une propriété.

## Comment le prouver plutôt que l'affirmer

La colonne `recall@0FA` vaut **0,9464 pour les deux lignes**. Elle est
sans seuil : elle mesure la séparabilité du modèle, pas le placement du seuil.

Elle est donc identique — forcément, c'est le même modèle. **Tout l'écart entre
les deux lignes vient du seuil, et rien du modèle.** Un seul chiffre le
démontre.

## La leçon générale

Sur un problème à événements rares, **le seuil transporte autant de
performance que le modèle**. Un détecteur médiocre bien seuillé bat un bon
détecteur mal seuillé, et la littérature parle surtout de l'autre moitié.

Corollaire pratique : le ticket « améliorer le modèle » et le ticket « régler
le seuil » n'ont pas le même rapport coût/bénéfice. Le second est presque
toujours le moins cher, et presque toujours traité en dernier.

## Ce qu'aucun seuil ne peut réparer

Regardez `rolling-z` :

```
normal_max   = 5.096154
fault_median = 4.060765
```

Le pire score sain **dépasse** le score médian de panne. Les distributions se
chevauchent : il n'existe aucun seuil qui attrape la moitié des pannes sans
déclencher sur des fenêtres saines. Aucun réglage ne sauve ce détecteur — c'est
le détecteur qu'il faut changer.

Comparez à la règle en place :

```
normal_max   = 6.057389     A
fault_median = 13.525276    A
```

Un facteur deux de marge. C'est pour cela qu'elle obtient précision 1,000, et
c'est visible sans lancer un seul modèle.

**Ces deux nombres, lus côte à côte, en disent plus long que le PR-AUC** — et
ils se calculent en une ligne de pandas.

---

## Le balayage : l'amélioration la moins chère du projet

```bash
uv run excubia-evaluate --dataset v1-real --sensor CURRENT \
    --model ../apps/excubia-ml/models/v2-current-20260825 \
    --sweep 0.99,0.995,0.999,0.9999
```

| q | seuil | épisodes | rappel fenêtre | FP | grappes/jour |
|---|---|---|---|---|---|
| 0,99 | 0,6106 | **5/5** | 0,9643 | 173 | 46,77 |
| 0,995 | 0,6174 | **5/5** | 0,9464 | 87 | 32,68 |
| 0,999 | 0,6242 | **5/5** | 0,9464 | 29 | 12,96 |
| 0,9999 | 0,6310 | **5/5** | 0,9464 | **8** | **4,51** |

**Le rappel par épisode ne bouge pas.** De q=0,99 à q=0,9999, les fausses
alarmes tombent de 173 à 8 — **21 fois moins** — pour **une seule** fenêtre de
panne perdue, et **zéro** épisode perdu.

C'est là que se voit l'intérêt de compter par épisode plutôt que par fenêtre.
Au grain de la fenêtre, on « perd du rappel » (0,964 → 0,946) et on hésite. Au
grain de l'épisode — celui auquel un ordre de réparation est créé — **on ne perd
rien du tout.**

Le protocole p99 coûtait ~47 alarmes parasites par machine-jour et n'achetait
rien.

---

## Exercice

Trouvez le quantile auquel la forêt **recalibrée** atteint zéro fausse alarme,
et notez ce qu'est devenu son rappel.

```bash
uv run excubia-evaluate --dataset v1-real --sensor CURRENT \
    --model ../apps/excubia-ml/models/v2-current-20260825 \
    --sweep 0.99,0.999,0.9999,0.99999
```

**Question de maîtrise.** Le seuil du manifeste a été figé sur les scores
d'entraînement *synthétiques*, avant que la moindre donnée réelle soit scorée.
Pourquoi cela reste-t-il un bon protocole, alors même que le seuil qui en est
sorti n'est bon que par chance ?

<details><summary>Réponse</summary>

Parce que le protocole et son résultat se jugent séparément. Figer le seuil
avant de voir l'évaluation garantit que le chiffre publié est honnête — il n'a
pas été choisi pour bien paraître. Que ce seuil-là se révèle bon est une
chance ; qu'il soit **mesurable** est la conséquence du protocole.

Si le seuil avait été choisi après coup sur MA-SK-02, on aurait obtenu un
meilleur chiffre et on n'aurait rien su de sa valeur en production. Le
protocole ne sert pas à obtenir un bon score, il sert à ce que le score veuille
dire quelque chose.
</details>
