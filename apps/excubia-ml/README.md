# excubia-ml — le sidecar de scoring

Un service Python qui fait une seule chose : recevoir les **huit features** d'une
fenêtre de 60 s et rendre un score d'anomalie. Il ne fenêtre pas, ne lit aucune
base, ne s'entraîne jamais. NestJS possède tout le reste.

```
Jetson (MQTT, 2 s)  →  NestJS (fenêtre 60 s / pas 10 s, 8 features)
                           → POST /v1/score → ce service → { anomaly_score, alert }
```

## Démarrer

```bash
pip install -r requirements.txt
uvicorn service.app:app --port 8001
curl localhost:8001/v1/meta
```

Ou `docker compose up` — le conteneur écoute sur 8000, l'hôte publie sur 8001.

## Le contrat

```http
POST /v1/score
{"mean":3.28,"std":0.61,"min":2.4,"max":4.1,
 "range":1.7,"slope":0.0,"deviation":0.04,"delta_lag1":0.05}

200 {"anomaly_score":0.4263, "threshold":0.7017, "alert":false,
     "model_version":"v2-current-20260825", ...}
```

`alert` est le drapeau produit : `anomaly_score >= threshold`. Rien d'autre à
recalculer côté appelant.

| Route | Rôle |
|---|---|
| `GET /health` | **503 tant que le modèle n'est pas chargé** — c'est ce qui rend le *fail closed* implémentable |
| `GET /v1/meta` | version, seuil, ordre des colonnes, provenance |
| `POST /v1/score` | le contrat de production |
| `POST /v1/score/batch` | pour le harnais de parité (~13 000 fenêtres) |
| `GET /v1/playback` | démo et pédagogie seulement |

**Les champs superflus sont refusés** (`extra="forbid"`). Une faute de frappe du
client — `deltaLag1` au lieu de `delta_lag1` — donne un 422, jamais un score
calculé contre une feature que l'appelant n'a pas envoyée.

## Ce que le service refuse de servir

`Detector.load()` échoue plutôt que d'avertir, dans cet ordre :

1. **sha256 de l'artefact ≠ manifest** — les octets ne sont pas ceux décrits.
2. **version scikit-learn ≠ manifest** — dépickler une forêt d'arbres sous une
   autre version *réussit* et renvoie d'autres nombres. C'est le cas canonique
   du chargement qui a l'air correct et ne l'est pas.
3. **`n_features_in_` ≠ 8**, ou ordre des colonnes du manifest ≠ contrat de fil.
   L'ordre est positionnel dans le modèle : deux colonnes interverties donnent
   un score faux sur chaque fenêtre, avec un HTTP 200 à chaque fois.

Un service qui sert un modèle dont il ne peut pas répondre échoue en silence
pendant des mois. Un service qui refuse de démarrer échoue au déploiement,
devant la personne qui l'a causé.

## La négation du score

```python
anomaly_score = -model.score_samples(X)
```

`score_samples` rend environ **−0,42** sur une fenêtre saine et *monte* vers 0
à mesure que le point est plus normal — direction opposée au seuil. Le renvoyer
tel quel produit `alert=false` sur chaque fenêtre, pour toujours, avec un
service qui paraît parfaitement sain. C'est enregistré dans le manifest sous
`score_transform`, précisément pour que personne n'ait à le deviner.

## Versionner un modèle

Le **nom du répertoire est la version**. `models/v2-current-20260825/` contient
l'artefact, son manifest, la baseline et les fixtures. Déployer un nouveau
modèle, c'est créer un répertoire et changer `ML_MODEL_DIR` ; rien n'est écrasé,
donc revenir en arrière est un redéploiement.

Le seuil se lit **dans le manifest**, jamais dans une variable d'environnement.
Une variable le rendrait modifiable sans que la version bouge, et la colonne
`modelVersion` enregistrée sur chaque score cesserait d'identifier ce qui a
produit ce score.

## Parité avec TypeScript

`models/<version>/golden_vectors.json` est produit par
`tools/emit_golden_vectors.py`, qui appelle **le vrai** `excubia_ml.windows` —
jamais un calcul à la main, qui ne testerait que la personne qui l'a tapé.

```bash
PYTHONPATH=../../ml-research/src python tools/emit_golden_vectors.py
```

Le même fichier est lu par `apps/excubia-server/src/ml/window-features.spec.ts`.
Les 13 cas couvrent les bornes exactes des règles d'acceptation — un trou de
**exactement 5,0 s est accepté**, 5,001 s ne l'est pas — l'intervalle semi-ouvert
`[start, start+60)`, la première fenêtre d'une série qui n'est pas scorée, et
deux cas qui figent des comportements connus :

- **`running-to-off-straddle`** — la sous-population qui produit réellement le
  1 % d'alertes. Ce ne sont pas des tirages aléatoires en queue de
  distribution, ce sont des fenêtres à cheval sur un changement d'état.
- **`stuck-sensor-not-detected`** — la forêt ne détecte **pas** un capteur
  bloqué (0/17 mesuré). Le cas est épinglé pour que personne ne « corrige » ce
  symptôme en baissant le seuil : il faudrait ~9 % de fausses alarmes. La bonne
  réponse est une règle de deux lignes à côté de `classifyCurrent`.

Tolérances : **1e-12 relatif** partout, **1e-9 absolu** pour `slope` seul.
Ce n'est pas de la prudence : reconstruire le jeu v2 sous un autre NumPy a
reproduit chaque colonne au bit près **sauf `slope`**, qui a bougé de 1,388e-16
— un ULP, parce que `np.polyfit` passe par un `lstsq` sur une Vandermonde.
Ne pas relâcher les autres à 1e-6 pour faire passer `slope` : cela masquerait un
vrai bug sur `mean` derrière une bizarrerie numérique connue.

## Ce que ce modèle est, et n'est pas

> **Il n'a jamais vu de télémétrie Excubia réelle.** Il est entraîné sur des
> données synthétiques (`excubia_ml.simulator.generate`). Le jeu v2 est
> *normal-only* : aucune étiquette, aucun épisode de panne, donc **aucun chiffre
> de rappel ou de précision n'existe pour ce modèle.**

Ce n'est pas un aveu d'échec, c'est le point de départ. Le mode SHADOW côté Nest
enregistre chaque fenêtre avec ses huit features : c'est là que naîtra le jeu de
données réel, et le seuil devra être recalculé dessus — même forêt, nouveau
`model_version`, une édition de manifest et pas un réentraînement.

Détection mesurée sur injection synthétique, pour situer :

| Défaut injecté | Détecté |
|---|---|
| Surintensité en marche, 12 A | 10/10 |
| Rampe de roulement, +2,5 A sur 2 h | 22/725 — **mais elle culmine à ~7 A, donc la règle 9 A reste muette.** C'est tout l'argument métier |
| Capteur bloqué à 3,5 A | **0/17** — une règle de deux lignes en attrape 7/17 sans aucune fausse alarme |

## Tests

```bash
pytest          # 33 tests
```

`tests/test_service.py` est copié **sans modification** depuis `ml-research/` :
il spécifiait déjà ce service, et il était rouge en permanence parce que le
paquet `service/` n'existait pas.
