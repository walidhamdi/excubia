# Evaluation — v1-real / CURRENT

**Genere le** 2026-09-21T10:35:56+00:00 · **machines d'evaluation** MA-SK-02 · **classes** REAL_FAULT, VERIFIED_NORMAL

## Lire ce tableau

- `eval_set` de v1 est un sur-ensemble de `train` (44,7 % de recouvrement) ;
  l'evaluation est bornee a MA-SK-02, qui n'a jamais servi a l'entrainement.
- Le seuil de chaque detecteur est le **quantile de ses propres scores
  d'ENTRAINEMENT**. Aucun seuil n'est choisi sur l'evaluation.
- `recall@0FA` est sans seuil : le rappel atteignable a zero fausse alarme.
  C'est la colonne qui compare les detecteurs sans arbitrer pour eux.
- ROC-AUC est imprime mais trompeur a cette prevalence — lire PR-AUC.

## Resultats

| Detecteur | seuil | PR-AUC | Episodes | IC 95 % | Precision | Rappel | FP | grappes/j | recall@0FA |
|---|---|---|---|---|---|---|---|---|---|
| `iforest:v2-current-20260825` | 0.701702 | **0.9522** | 5/5 | [0.6206, 1.0] | 1.0 | 0.8214 | 0 | 0.0 | 0.9464 |
| `iforest:v2-current-20260825 (recalibre)` | 0.610592 | **0.9522** | 5/5 | [0.6206, 1.0] | 0.2379 | 0.9643 | 173 | 46.77 | 0.9464 |
| `incumbent-rule(CURRENT 9.0)` | 9.0 | **0.9826** | 5/5 | [0.6206, 1.0] | 1.0 | 0.9286 | 0 | 0.0 | 0.9643 |
| `abs-deviation` | 2.593384 | **0.947** | 5/5 | [0.6206, 1.0] | 0.2411 | 0.9643 | 170 | 32.12 | 0.9107 |
| `rolling-z` | 3.260277 | **0.5424** | 5/5 | [0.6206, 1.0] | 0.2361 | 0.6071 | 110 | 34.37 | 0.3929 |
| `flatline-rule` | 0.5 | **0.0036** | 0/5 | [0.0, 0.3794] | 0.0 | 0.0 | 66 | 23.1 | 0.0 |

Prevalence : **0.3639%** — 56 fenetres de panne contre 15334 verifiees normales.

## Les trois corrections que le comptage naif ne fait pas

1. **Grappes.** 0 fenetres alarmantes font 0 evenements : a 60 s de fenetre sur 10 s de pas, un defaut en allume jusqu'a six.
2. **Jours observes.** 1.775 jours reellement couverts, contre 4.173 calendaires. Les trous de telemetrie sont retires.
3. **n effectif.** 83 % de recouvrement : les intervalles sont calcules sur les blocs independants, pas sur les fenetres.

## Balayage du seuil

| Detecteur | q | seuil | episodes | rappel fenetre | FP | grappes/jour |
|---|---|---|---|---|---|---|
| `iforest:v2-current-20260825` | 0.99 | 0.610592 | 5/5 | 0.9643 | 173 | 46.77 |
| `iforest:v2-current-20260825` | 0.995 | 0.617392 | 5/5 | 0.9464 | 87 | 32.68 |
| `iforest:v2-current-20260825` | 0.999 | 0.624175 | 5/5 | 0.9464 | 29 | 12.96 |
| `iforest:v2-current-20260825` | 0.9999 | 0.630951 | 5/5 | 0.9464 | 8 | 4.51 |
| `abs-deviation` | 0.99 | 2.593384 | 5/5 | 0.9643 | 170 | 32.12 |
| `abs-deviation` | 0.995 | 2.821279 | 5/5 | 0.9643 | 110 | 21.41 |
| `abs-deviation` | 0.999 | 3.241209 | 5/5 | 0.9464 | 36 | 7.89 |
| `abs-deviation` | 0.9999 | 3.748069 | 5/5 | 0.9286 | 14 | 3.38 |
| `rolling-z` | 0.99 | 3.260277 | 5/5 | 0.6071 | 110 | 34.37 |
| `rolling-z` | 0.995 | 3.575056 | 5/5 | 0.5536 | 58 | 18.59 |
| `rolling-z` | 0.999 | 4.064901 | 5/5 | 0.5 | 16 | 5.63 |
| `rolling-z` | 0.9999 | 4.671118 | 5/5 | 0.4464 | 2 | 1.13 |

## Delai de detection

- `iforest:v2-current-20260825` : mediane **70.0 s**
- `iforest:v2-current-20260825 (recalibre)` : mediane **60.0 s**
- `incumbent-rule(CURRENT 9.0)` : mediane **70.0 s**
- `abs-deviation` : mediane **60.0 s**
- `rolling-z` : mediane **60.0 s**
- `flatline-rule` : mediane **None s**

> Plancher : 60.0 s. Une fenetre de 60 s ne peut pas alerter plus tot. La regle a seuils, en production, s'applique a chaque trame (~2 s) : le chemin ML est structurellement plus lent d'environ une fenetre.
