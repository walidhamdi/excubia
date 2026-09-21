# Modèle de signal — AR(1) à retour à la moyenne

Le simulateur tirait chaque mesure indépendamment. C'était du **bruit blanc** :
autocorrélation nulle par construction, donc des fenêtres glissantes constantes
et rien à apprendre pour un détecteur d'anomalies.

---

## 1. Ce qui a changé

```ts
// AVANT — chaque mesure tirée à neuf
base = baselineMin + random() × span      // ← tirage uniforme PLEIN SPAN
next = base + bruit

// APRÈS — le processus se souvient
next = μ + φ × (prev − μ) + σ × ε
prev = next
```

Le vrai coupable n'était pas le terme de bruit : c'était le **tirage uniforme de
la baseline à chaque tick**. Pour le courant (2–4 A) il portait `span²/12 = 0.333`
de variance contre `0.03` pour le bruit — **91 % du signal**.

## 2. Le mapping — et pourquoi il compte

| | Valeur | |
|---|---|---|
| **μ** | `(baselineMin + baselineMax) / 2` | le centre de la bande |
| **σ** *stationnaire* | `noise` | ← lire ci-dessous |
| **σ_ε** *innovation* | `noise × √(1 − φ²)` | dérivée |
| **φ** | `phi`, défaut `0.9` | 1/(1−φ) ≈ 10 mesures de mémoire |

> ### `noise` est l'écart-type **stationnaire**, pas l'innovation
>
> Un AR(1) d'innovation σ_ε a un écart-type stationnaire `σ_ε/√(1−φ²)` — **2,29×**
> à φ=0.9. Prendre `noise` pour l'innovation aurait donné, sur le courant
> (μ=3, noise=0.3), un écart-type réel de **0,688**.
>
> Le seuil `OVERCURRENT` d'Excubia est à **5 A**. z = (5−3)/0.688 = **2,9** →
> 0,19 % des mesures. À 2 s de cadence : **un franchissement toutes les
> ~17 minutes**, donc un ordre de réparation fantôme, sur une machine saine —
> polluant exactement les étiquettes que ce signal sert à produire.
>
> Avec `σ_stat = noise = 0.3` : z = **6,7**. Vérifié sur 20 000 mesures, maximum
> observé **4,14**.
>
> Bonus : `baselineMin/Max` redevient une bande réellement occupée au lieu d'une
> plage tirée au sort.

## 3. Composition avec les pannes — deux natures

**Le contrat de `generateReading` rend la règle structurelle** plutôt que confiée
à la discipline de l'appelant :

```ts
interface Sample {
  emit: number | null;   // ce qu'on publie
  process: number;       // la valeur VRAIE — alimente `prev`, TOUJOURS
}
```

Un mode « donnée » n'a **aucun moyen** d'écrire dans `process`, donc aucun moyen
d'empoisonner la mémoire.

| Mode | Nature | Effet |
|---|---|---|
| `spike` | **MACHINE** | impulsion `μ(f−1)` sur la valeur, ~1 mesure sur 10 |
| `drift` | **MACHINE** | μ s'éloigne : `μ + span·f·tick/100` |
| `target` | **MACHINE** | μ devient la valeur d'alarme |
| `dropout` | **DONNÉE** | `emit = null`, **`process` avance** |

### Pourquoi `spike` est une impulsion et non un décalage de μ

Un μ déplacé **un seul tick** est écrasé par le retour à la moyenne :
`next = μf + φ(prev − μf)` donne, avec `prev ≈ μ`, environ `μ(f(1−φ) + φ)` =
**1,2 μ** à f=3, φ=0.9. Un pic de 20 % au lieu de 300 % — l'anomalie
disparaîtrait dans le bruit.

L'impulsion porte la valeur à `μ·f`, puis `prev` la fait décroître en `φⁿ` :
**un à-coup laisse une traînée d'une dizaine de mesures**. C'est plus juste
physiquement qu'un échantillon isolé, et c'est précisément la structure
autocorrélée recherchée.

> ⚠️ **Changement de comportement.** Un `spike` n'est plus une mesure isolée.
> Pour revenir à l'ancien comportement, il suffit de le traiter comme
> `dropout` — c'est-à-dire de ne pas réinjecter l'impulsion dans `process`.

### `target` ne téléporte plus

μ devient la valeur d'alarme et le processus y **converge en ~10 mesures**
(l'écart restant décroît en `φⁿ` : 31 % après 11 mesures, 1 % après 60). Sur une
fenêtre de panne très courte (< 20 s à 2 s de cadence), le seuil peut donc être
franchi plus tard qu'avant.

## 4. Reproductibilité

`VirtualJetson.seed` (null = aléa non reproductible, le comportement d'avant).
PRNG **mulberry32**, aucune dépendance. **Un flux par capteur**, dérivé de
`seed ⊕ hash(sensorId)` — sinon l'ordre d'ordonnancement des `setInterval`
déciderait des valeurs et la reproductibilité ne serait qu'apparente.

> **État : les 7 boîtiers portent tous une graine.** Aucun n'est plus en aléa
> non reproductible.

⚠️ **Les graines doivent tenir dans un `Int` Prisma** — entier signé 32 bits.
Une valeur dérivée d'un FNV-1a brut monte à 2³²−1 et SQLite l'accepte sans
broncher en écriture directe ; c'est Prisma qui échoue **à la lecture**
(`P2023: Value … does not fit in an INT column`), et c'est `GET /jetsons` tout
entier qui tombe. Masquer par `& 0x7FFFFFFF`, et écrire par l'API plutôt qu'en
SQL brut : l'API a le type, `sqlite3` ne l'a pas.

## 5. Vérification — les chiffres

`npx jest src/simulation/ar1-memory.spec.ts`

Capteur `current`, μ=3, noise=0.3, N=4000, fenêtre 30 :

| | avant (φ=0) | après (φ=0.9) | |
|---|---|---|---|
| autocorrélation lag 1 | −0,0055 | **0,8855** | ≈ φ |
| autocorrélation lag 2 | 0,0088 | **0,7822** | ≈ φ² |
| autocorrélation lag 5 | −0,0005 | 0,5280 | |
| écart-type de la **moyenne glissante** | 0,0488 | **0,1726** | **×3,5** |
| écart-type de l'**écart-type glissant** | 0,0356 | 0,0602 | |
| écart-type de la **pente glissante** | 0,0062 | **0,0150** | **×2,4** |
| moyenne du signal | 3,0025 | 3,0107 | μ = 3 ✓ |
| écart-type du signal | 0,3005 | 0,2818 | noise = 0,3 ✓ |
| max sur 20 000 mesures | — | **4,14** | seuil 5,0 ✓ |

Les trois features glissantes ne sont plus des constantes : c'est le critère de
réussite du lot.

> **Une note statistique.** Avec φ=0.9, une série de 200 mesures ne vaut que
> `n(1−φ)/(1+φ) ≈ 10` échantillons **indépendants**. Un test qui estimerait un
> écart-type sur 200 points échouerait une fois sur trois — la mémoire qu'on
> vient d'ajouter est précisément ce qui rend les échantillons redondants. Les
> vérifications tournent donc sur 4 000.

## 6. Migration

`20260806100000_ar1_memory` — `VirtualSensor.phi` (défaut 0.9) et
`VirtualJetson.seed` (nullable). **Base du simulateur uniquement.**

La redéfinition de table est ce que SQLite impose pour une colonne `NOT NULL`
avec défaut ; l'`INSERT … SELECT` recopie chaque colonne nommément. Prouvé sur
copie : **7 boîtiers, 15 capteurs identiques**.

**φ = 0 restitue exactement le comportement d'avant** — le retour en arrière est
un changement de configuration, pas une migration inverse.

## 7. Vérité terrain — `FaultInjectionEpisode`

Livré après ce document. Chaque fenêtre de panne effectivement jouée est
**persistée** dans le SQLite du simulateur :

```prisma
model FaultInjectionEpisode {
  id String @id @default(uuid())
  jetsonId String
  matricule String?
  sensorId String
  sensorType String
  faultMode String
  startedAt DateTime
  endedAt DateTime?
  ...
}
```

Migration `20260807180000_fault_injection_episode`. Le runner ouvre la ligne à
l'entrée en panne et la ferme à la sortie ; `stop()` ferme les épisodes en
cours. La fermeture passe par `updateMany({ where: { id, endedAt: null } })` :
un épisode fermé est **immuable**.

**Aucune clé étrangère, délibérément.** `VirtualSensor` cascade depuis
`VirtualJetson` ; une FK détruirait la vérité terrain à la suppression d'un
boîtier. Or c'est précisément la donnée qu'on ne peut pas reconstruire.

Deux pièges de stockage pour qui lira cette table :

- `sensorType` y est en **minuscules** (`current`), alors que `Event.sensorType`
  côté Excubia est un enum en **majuscules**. Une jointure naïve ne rapproche
  rien et renvoie « zéro chevauchement » — un faux négatif silencieux.
- `startedAt` / `endedAt` sont des **entiers en millisecondes** (Prisma
  `DateTime` sur SQLite), pas des secondes.

C'est cette table que consomme `datasets/v1/` — voir
[`datasets/v1/README.md`](../../../datasets/v1/README.md).

## 8. Hors périmètre

Couplage entre capteurs, indice de santé, rampes de dégradation, RUL, et
**dynamique conditionnée au régime** (μ/σ différents selon OFF/IDLE/RUNNING/PEAK).
Une baseline stable par capteur plus la mémoire AR(1), rien de plus.

*Le régime conditionné se brancherait naturellement sur `mu` — c'est déjà une
variable locale que les modes de panne déplacent. Une ligne, le jour venu.*
