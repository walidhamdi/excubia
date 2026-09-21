# 00 — L'environnement, et pourquoi `uv sync` ne marchait pas

## Le problème

Tous les README de l'arbre prescrivaient :

```bash
uv sync
uv run jupyter notebook notebooks/01_train_first_model_v2.ipynb
```

Aucune de ces deux commandes ne fonctionnait. `uv sync` a besoin d'un
`pyproject.toml` ; il n'y en avait pas. Un environnement existait bien, dans
`.venv/`, mais construit à la main : **rien ne le décrivait, donc personne
d'autre ne pouvait le reconstruire** — et « personne d'autre » inclut vous-même
dans six mois, sur une autre machine.

## Maintenant

```bash
cd ml-research
uv sync --extra dev
uv run pytest
```

Sortie attendue :

```
221 passed, 1 skipped in 38.40s
```

Notez ce qui n'est **pas** là : `PYTHONPATH=src` devant la commande. Le chemin
est déclaré dans `pyproject.toml` (`[tool.pytest.ini_options] pythonpath`), donc
il vaut pour pytest, pour `uv run python`, et pour l'éditeur.

## La ligne la plus importante du fichier

```toml
"scikit-learn==1.9.0",
```

Elle doit valoir `manifest["sklearn_version"]`. Si les deux divergent,
`Detector.load()` **refuse** de charger le modèle
(`apps/excubia-ml/service/scoring.py`).

Le refus est délibéré, et la raison mérite d'être comprise : **dépickler un
estimateur scikit-learn d'une autre version RÉUSSIT.** Vous n'obtenez pas
d'exception. Vous obtenez un objet qui a l'air d'un `IsolationForest`, qui
répond à `score_samples`, et qui rend d'autres nombres. Le seuil, lui, n'a pas
bougé. Un détecteur qui se trompe en silence est pire qu'un détecteur en panne :
le second, on le répare.

C'est aussi pourquoi les versions sont épinglées à ce que contient
l'environnement **et non à la dernière en date**. Cet environnement est celui
qui a produit tous les chiffres du dépôt.

### Exercice

Cassez l'épinglage et regardez le refus :

```bash
uv pip install "scikit-learn==1.8.0"
cd ../apps/excubia-ml && python -c "
from service.scoring import Detector
Detector.load()   # doit lever, pas avertir
"
cd ../../ml-research && uv sync --extra dev   # remettre en état
```

**Question de maîtrise.** `numpy` est épinglé aussi. Quelle feature dépend de
la version de numpy, et à quelle précision ?

<details><summary>Réponse</summary>

`slope`. Elle passe par `np.polyfit`, donc par `lstsq` sur une matrice de
Vandermonde. Un changement de version l'a déjà déplacée d'un ULP — 1,388e-16.
C'est pour cela que les tests de parité TypeScript
(`apps/excubia-server/src/ml/window-features.spec.ts`) tolèrent 1e-9 en absolu
sur `slope` seulement, et 1e-12 en relatif partout ailleurs.
</details>
