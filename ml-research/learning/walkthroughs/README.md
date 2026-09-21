# Walkthroughs

Des documents courts, chacun attaché à une commande qu'on lance pour de vrai.
Même règle que [`../notes/EMPIRICAL_FINDINGS.md`](../notes/EMPIRICAL_FINDINGS.md) :
**aucun chiffre sans la commande qui l'a produit.**

| # | Document | Ce qu'on y apprend |
|---|---|---|
| 00 | [environnement et CLI](00_environment_and_cli.md) | Pourquoi `uv sync` ne marchait pas, et pourquoi scikit-learn est épinglé |
| 01 | [entraîner de façon reproductible](01_reproducible_training.md) | Pourquoi le seuil se reproduit au bit près et pas le sha256 |
| 02 | [la première évaluation réelle](02_first_real_evaluation.md) | **Le document central.** Ce que vaut vraiment le détecteur |
| 03 | [le seuil EST le modèle](03_the_threshold_is_the_model.md) | Le résultat le plus contre-intuitif du projet |
| 04 | [expériences d'amélioration](04_improvement_experiments.md) | Ce qui vaut la peine, mesuré — et ce qui ne la vaut pas |

Ordre conseillé : 00 → 02 → 03. Le 01 et le 04 se lisent après.
