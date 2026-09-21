# Evaluation — v1-real / VIBRATION

**Genere le** 2026-09-21T10:35:47+00:00 · **machines d'evaluation** MA-SK-02 · **classes** REAL_FAULT, VERIFIED_NORMAL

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
| `incumbent-rule(VIBRATION 0.8)` | 0.8 | **0.9431** | 2/2 | [0.3332, 1.0] | 1.0 | 0.6863 | 0 | 0.0 | 0.9412 |
| `abs-deviation` | 2.532023 | **0.7745** | 2/2 | [0.3332, 1.0] | 0.1554 | 0.7647 | 212 | 41.16 | 0.7647 |
| `rolling-z` | 3.149213 | **0.1889** | 2/2 | [0.3332, 1.0] | 0.0773 | 0.2941 | 179 | 50.74 | 0.1176 |

Prevalence : **0.3317%** — 51 fenetres de panne contre 15325 verifiees normales.

## Les trois corrections que le comptage naif ne fait pas

1. **Grappes.** 0 fenetres alarmantes font 0 evenements : a 60 s de fenetre sur 10 s de pas, un defaut en allume jusqu'a six.
2. **Jours observes.** 1.774 jours reellement couverts, contre 4.173 calendaires. Les trous de telemetrie sont retires.
3. **n effectif.** 83 % de recouvrement : les intervalles sont calcules sur les blocs independants, pas sur les fenetres.

## Balayage du seuil

| Detecteur | q | seuil | episodes | rappel fenetre | FP | grappes/jour |
|---|---|---|---|---|---|---|
| `abs-deviation` | 0.99 | 2.532023 | 2/2 | 0.7647 | 212 | 41.16 |
| `abs-deviation` | 0.995 | 2.768301 | 2/2 | 0.7647 | 118 | 24.24 |
| `abs-deviation` | 0.999 | 3.321999 | 2/2 | 0.7647 | 18 | 3.38 |
| `abs-deviation` | 0.9999 | 3.878047 | 2/2 | 0.7647 | 0 | 0.0 |
| `rolling-z` | 0.99 | 3.149213 | 2/2 | 0.2941 | 179 | 50.74 |
| `rolling-z` | 0.995 | 3.385525 | 2/2 | 0.2353 | 103 | 33.26 |
| `rolling-z` | 0.999 | 3.834049 | 2/2 | 0.1961 | 24 | 9.02 |
| `rolling-z` | 0.9999 | 4.307637 | 2/2 | 0.1765 | 6 | 3.38 |

## Delai de detection

- `incumbent-rule(VIBRATION 0.8)` : mediane **120.0 s**
- `abs-deviation` : mediane **120.0 s**
- `rolling-z` : mediane **115.0 s**

> Plancher : 60.0 s. Une fenetre de 60 s ne peut pas alerter plus tot. La regle a seuils, en production, s'applique a chaque trame (~2 s) : le chemin ML est structurellement plus lent d'environ une fenetre.
