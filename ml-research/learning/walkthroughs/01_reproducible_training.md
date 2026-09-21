# 01 — Entraîner de façon reproductible

## La commande

```bash
uv run excubia-train --dataset v2-synth --sensor CURRENT \
    --out /tmp/v2-repro --model-version v2-repro \
    --assert-threshold 0.7017017824875763
```

```
modele        : v2-repro
fenetres      : 25908 (all8, 8 colonnes)
seuil (q=0.99) : 0.7017017824875763
score_digest  : 50714cc4d1db5e63…
artefact      : /tmp/v2-repro/isolation_forest_current.joblib  sha256 cf3beec6e0670f03…
porte seuil   : OK (attendu 0.7017017824875763)
```

Le seuil se reproduit **au dernier bit**. Le sha256, non — l'artefact livré
porte `1386cedaaa99d329…`.

## Pourquoi l'un et pas l'autre

Un `.joblib` est un pickle. Ses octets dépendent de la version de joblib, du
protocole de pickle, des métadonnées de dtype numpy, et de quels attributs de
l'estimateur existent — `n_jobs=-1` est picklé, par exemple. **Rien de tout
cela n'est le comportement du modèle.**

Les trois artefacts v2 du dépôt pèsent 2 320 061, 2 320 861 et 2 321 389
octets. Même recette, même graine, mêmes données.

Et pourtant `cf3beec6e0670f03…` n'est pas un hasard : c'est **exactement** le
sha de `apps/excubia-ml/models/v2-current-demo/`. La chaîne est donc
reproductible octet pour octet *dans cet environnement* ; elle ne l'est pas
contre un artefact construit ailleurs, il y a un mois, avec d'autres versions.

## Ce qu'on garde, et ce qu'on ajoute

**`artifact_sha256` reste** — mais comme contrôle d'**intégrité** : *ce fichier
est-il bien celui que ce manifeste décrit ?* C'est exactement l'usage qu'en
fait `Detector.load()`, et il est légitime.

**`score_digest` s'ajoute** — sha256 des scores du modèle sur les 1 000
premières lignes d'entraînement, dans l'ordre du fichier :

```python
scores = -model.score_samples(probe)
digest = sha256(np.ascontiguousarray(scores, dtype="<f8").tobytes())
```

Deux modèles qui s'accordent dessus rendent les mêmes scores sur toute entrée
que les arbres distinguent — quelle que soit la version de joblib. **C'est le
comportement qu'on veut épingler, pas les octets.**

## La porte de déterminisme

`--assert-threshold` sort en code non nul si le seuil diffère. Trois
assertions valent la peine d'être automatisées :

| assertion | pourquoi |
|---|---|
| seuil identique | c'est le nombre qui décide en production |
| nombre de fenêtres | attrape un jeu de données modifié sous vos pieds |
| `score_digest` | attrape un changement de comportement que le seuil masquerait |

Le sha256, lui, ne doit être vérifié **que** si `(python, sklearn, numpy,
joblib)` correspond au `build_env` enregistré. Une porte qui passe en silence
sous une autre chaîne d'outils est pire qu'une porte qui dit pourquoi elle
s'abstient.

## Le protocole anti-fuite est du flux de contrôle

`train.py` **n'importe jamais** le fichier d'évaluation. Pas « le charge sans
s'en servir » — ne l'ouvre pas. `evaluate` est un autre processus, qui lit un
artefact déjà écrit.

Il n'existe pas d'option `--threshold-source eval`. **L'absence de l'option est
le protocole** : une consigne se contourne par distraction, une option absente
ne se contourne pas.

## Exercice

Changez **uniquement** `n_jobs`, qui n'affecte pas les arbres :

```bash
uv run excubia-train --dataset v2-synth --sensor CURRENT --out /tmp/a --model-version a
# puis editez n_jobs dans train.py, relancez vers /tmp/b
diff <(jq -r .artifact_sha256 /tmp/a/manifest.json) <(jq -r .artifact_sha256 /tmp/b/manifest.json)
diff <(jq -r .score_digest    /tmp/a/manifest.json) <(jq -r .score_digest    /tmp/b/manifest.json)
```

Le premier diffère, le second non. C'est toute la démonstration.

**Question de maîtrise.** Le manifeste fait onze clés obligatoires. Pourquoi
`provenance_warning` en fait-elle partie, alors que c'est du texte libre qu'aucun
code ne lit ?

<details><summary>Réponse</summary>

`Detector.meta` y accède **directement** (`manifest["provenance_warning"]`, pas
`.get()`), donc son absence lève. C'est délibéré : le champ force quiconque
construit un modèle à écrire d'où viennent ses données. Le modèle v2 a tourné
des semaines avec « ce modèle n'a JAMAIS vu de télémétrie Excubia réelle »
dans son manifeste — et c'est cette phrase, pas un test, qui a empêché qu'on
lui fasse confiance trop vite.
</details>
