# 04 — Améliorer : ce qui marche, mesuré

Règle de ce document : **la prédiction est écrite avant le chiffre, et ce qui
la falsifierait est écrit avec elle.** Une expérience dont on ne sait pas
d'avance ce qui l'infirmerait n'est pas une expérience.

Référence à battre, sur MA-SK-02 / CURRENT :

```
regle en place (max >= 9 A)   PR-AUC 0.9826   recall@0FA 0.9643   0 fausse alarme
```

---

## D0 — Déplacer le seuil avant de toucher au modèle

**Prédiction.** Le rappel par épisode tiendra pendant que les fausses alarmes
s'effondrent.
**Falsifiée si** le rappel par épisode descend sous 5/5 avant que les FP
passent sous ~10.

| q | épisodes | rappel fenêtre | FP |
|---|---|---|---|
| 0,99 | 5/5 | 0,9643 | 173 |
| 0,9999 | 5/5 | 0,9464 | **8** |

**21 fois moins de fausses alarmes, zéro épisode perdu.** Non falsifiée.

Coût : aucun. Pas de changement de modèle, pas de changement de contrat, pas
de nouveau fichier à déployer — un nombre dans un manifeste.

**C'est le meilleur rapport effort/résultat du projet, et il ne s'agit pas
d'apprentissage automatique.**

---

## D1 — Retirer les deux features redondantes

`range ≡ max − min` exactement. `corr(mean, deviation) = 1,0` exactement, par
machine. Le rang numérique de la matrice de conception est **7 sur 8**.

Une forêt d'isolation tire son axe de coupe **uniformément au hasard** : deux
colonnes redondantes ne sont pas neutres, elles détournent une part des
coupes vers une direction déjà couverte.

**Prédiction.** Retirer `range` et `deviation` améliore, ou ne change rien.
**Falsifiée si** le PR-AUC baisse.

```bash
for fs in all8 no-redundant6 no-deviation7; do
  uv run excubia-train --dataset v1-real --sensor CURRENT --features $fs --out /tmp/$fs
  uv run excubia-evaluate --dataset v1-real --sensor CURRENT --model /tmp/$fs --baseline ""
done
```

| jeu de features | PR-AUC | recall@0FA | FP @ p99 |
|---|---|---|---|
| `all8` | 0,9139 | 0,3571 | 252 |
| **`no-redundant6`** | **0,9541** | **0,6250** | 224 |
| `no-deviation7` | 0,9392 | 0,5893 | 237 |

Non falsifiée : **+0,040 de PR-AUC, et le rappel à zéro fausse alarme passe de
0,357 à 0,625** — 75 % de mieux en relatif.

### Mais il ne faut pas l'expédier

Changer le jeu de features casse un contrat qui traverse deux langages :

- `apps/excubia-ml/service/columns.py`
- `manifest["feature_columns"]`
- `apps/excubia-server/src/ml/window-features.ts`
- les vecteurs témoins, dans **deux** emplacements
- `test_column_order.py` et `window-features.spec.ts`

Tout ça pour +0,04 sur un modèle qui reste derrière une règle d'une ligne
(0,9541 contre 0,9826). **Mesurer, écrire, ne pas expédier.** Connaître le coût
est le livrable ; `--features` refuse déjà de publier hors contrat.

---

## D2 — La règle « capteur bloqué » : une correction

Le dépôt crédite `(mean > 1.0) & (std < 0.10)` de **« 0 faux positif sur
38 141 fenêtres saines »**.

**Prédiction.** Ce chiffre ne tiendra pas sur des données réelles.

| | fenêtres saines | déclenchements |
|---|---|---|
| synthétique | 38 141 | **0** |
| **réel (MA-SK-02)** | 15 334 | **66** |

Non falsifiée. **~0,43 %, soit 23 grappes par machine-jour.** Le chiffre de 0
était synthétique.

Et son rappel est **non mesurable** : v1 ne contient aucun épisode de capteur
bloqué. Cette expérience ne peut que falsifier la règle, jamais la confirmer.

### Ce qu'on ne fait pas

`apps/excubia-ml/tests/test_golden_vectors.py::test_the_stuck_sensor_blind_spot_is_pinned`
épingle le fait que la forêt **ne détecte pas** ce défaut. On n'y touche pas :
l'angle mort est réel, et le test dit vrai.

Affaiblir une assertion encore vraie pour faire passer une construction, c'est
la manière dont un constat épinglé se transforme en build vert.

---

## D3 — Validation croisée par machine : ce qu'elle ne peut pas mesurer

**Correction de méthode, avant le chiffre :** la LOGO ne peut **pas** estimer
le rappel ici. Les 107 fenêtres de panne sont toutes sur MA-SK-02 — deux plis
sur trois n'ont aucun positif. Un « rappel en validation croisée à 3 plis »
calculé sur ce jeu serait une division par zéro déguisée.

Ce qu'elle mesure : la **stabilité des fausses alarmes**.

| machine retirée | fenêtres | pannes | taux de FA à son p99 |
|---|---|---|---|
| KO-WH-01 | 8 704 | 0 | 0,71 % |
| MA-SK-01 | 8 694 | 0 | 0,75 % |
| **MA-SK-02** | 15 390 | 56 | **1,64 %** |

Écart de **2,3×**. Les deux machines qui s'entraînent ensemble se généralisent
l'une à l'autre ; la machine réellement tenue à l'écart coûte deux fois plus.

À comparer avec `EMPIRICAL_FINDINGS.md` §5, où les machines **synthétiques**
diffèrent à la quatrième décimale et où la conclusion était que la séparation
par machine est « presque vide ». **Sur des données réelles, elle ne l'est pas
du tout.**

---

## D4 — D'autres modèles : la barre est haute

La barre n'est pas la forêt, c'est `max` tout seul : **PR-AUC 0,9826**.

**Prédiction, écrite d'avance : aucun modèle non supervisé ne la battra sur
v1.** Parce que v1 ne contient aucune panne sous le seuil — il n'y a rien à
trouver que `max` ne trouve déjà.

**Le supervisé n'est pas justifié**, et c'est falsifiable : 107 fenêtres, 7
épisodes, 83 % de recouvrement ⇒ ~18 positifs indépendants, une seule machine,
deux modes de panne. Un modèle supervisé apprendrait « MA-SK-02, 10 août,
≈11 A » — la règle des 9 A avec plus d'étapes et un pire mode d'échec.

Test de falsification : régression logistique en validation croisée
**leave-one-episode-out** (5 plis). Si le PR-AUC hors pli dépasse 0,9826 avec
un intervalle qui l'exclut, la recommandation est fausse. À n=5, l'intervalle
n'exclut rien — **et c'est le résultat** : le jeu ne peut pas porter la
question.

---

## D5 — L'artefact de transition n'existe pas dans le réel

`EMPIRICAL_FINDINGS.md` explique les ~1 % de fausses alarmes par les fenêtres
à cheval sur RUNNING→OFF, et `mean` y est trimodal (0,05 / 3,2 / 4,4 A).

Sur v1 réel, entraînement CURRENT :

```
mean : min 2,300  max 3,746  μ 3,003  σ 0,197
fenêtres sous 1 A : 0,00 %
```

**Unimodal. Aucun état OFF. Aucune population au repos.** L'explication décrit
le simulateur, pas l'usine.

Ce n'est donc pas une expérience sur le modèle mais sur la **fidélité du
simulateur** : fraction au repos simulée 13,87 % contre **0,00 %** réelle.

Conséquence à écrire noir sur blanc : **toute conclusion de
`EMPIRICAL_FINDINGS.md` qui repose sur les fenêtres de repos ou de transition
ne se transporte pas au réel** — y compris le mécanisme avancé pour expliquer
l'angle mort du capteur bloqué.

---

## Ce qui transfère, et ce qui ne transfère pas

| Constat | Transfère ? |
|---|---|
| `range ≡ max − min` exactement | **oui** |
| `corr(mean, deviation) = 1,0` | **oui** |
| rang 7 sur 8 | **oui** |
| `contamination="auto"` inutilisable (18 %) | **oui** |
| `mean` trimodal | **non** — unimodal dans le réel |
| 13,87 % de fenêtres au repos | **non** — 0,00 % |
| les 1 % de FA sont des transitions | **non** — pas de transitions |
| règle « capteur bloqué » à 0 faux positif | **non** — 66 sur 15 334 |
| la séparation par machine est « presque vide » | **non** — écart de 2,3× |

Quatre constats sur neuf ne survivent pas au passage au réel. Aucun n'était
faux : ils étaient **mesurés sur le simulateur**, et personne ne l'avait écrit
en tête de document.

C'est la raison d'être de l'en-tête ajouté à `EMPIRICAL_FINDINGS.md`.
