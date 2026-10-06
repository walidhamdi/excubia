# Jetson Manager — simulateur de boîtiers edge

Simule des Jetson pour tester tout le workflow Excubia — enrôlement, heartbeat,
télémétrie, bind/unbind, escalade — **sans matériel**.

Excubia ne peut pas distinguer un boîtier simulé d'un vrai : même contrat
d'enrôlement, mêmes topics MQTT, mêmes payloads.

## Deux contraintes tenues

**Le vrai Jetson et `excubia-edge` ne sont jamais touchés.** Ce projet est un
programme séparé. Aucun déploiement sur l'appareil, aucun refactor de l'edge.

**Aucune dépendance à Excubia.** Propre `package.json`, propre base (SQLite),
aucun import depuis `excubia-server`, aucun schéma Prisma partagé, **jamais**
d'écriture directe dans la base d'Excubia. Le simulateur ne parle à Excubia
que par le contrat device : MQTT + l'appel HTTP d'enrôlement.

## Démarrer

Prérequis : Excubia tourne (API + broker MQTT), et son
`DEVICE_ENROLLMENT_SECRET` est connu.

```bash
nvm use                       # Node 24

# API du simulateur
cd api
cp .env.example .env          # ajuster MQTT_HOST, EXCUBIA_API_URL, le secret
npm install
npm run setup                 # migration SQLite + client Prisma
npm run start:dev             # → http://localhost:3100

# Interface
cd ../web
npm install
npm start                     # → http://localhost:4200
```

## Le parcours

1. **Nouveau boîtier** — laissez le matricule **vide** : Excubia en attribuera
   un à l'enrôlement. Renseignez-le seulement si un super-admin a déjà déclaré
   le boîtier côté Excubia.
2. **Ajoutez des capteurs** — `current`, `vibration`, `tower`, `vision`, ou un
   type libre. Les profils par défaut sont calés **sous** les seuils d'Excubia :
   un capteur neuf est nominal et ne déclenche rien.
3. **Démarrez** — le boîtier s'enrôle, puis publie. Deux cas :
   - **Jeton société renseigné** (copié depuis Excubia › Boîtiers › Enrôlement
     automatique) : il rejoint directement cette société, `AVAILABLE`.
   - **Jeton vide** : il est seulement *détecté* et la table affiche son
     **code d'appairage** (`XXXX-XXXX`).
4. **Côté Excubia** — sur la machine, onglet Boîtier : choisissez le boîtier
   disponible (cas jeton) ou saisissez le code d'appairage (cas sans jeton) —
   l'admin de la société suffit, pas besoin du super-admin. La télémétrie se
   met à router vers cette machine. Le super-admin peut toujours adopter un
   détecté depuis la flotte, comme avant.
5. **Injectez une anomalie** — `spike`, `drift` ou `dropout`, à chaud depuis
   l'UI. L'escalade se déclenche.

## Les modes d'anomalie

| Mode | Effet | Ce qu'il reproduit |
|---|---|---|
| `spike` | ~1 mesure sur 10 multipliée par le facteur | Pic de courant, à-coup mécanique |
| `drift` | La valeur s'éloigne lentement, tick après tick | Usure — le défaut qu'un seuil fixe ne voit pas venir |
| `dropout` | ~1 mesure sur 3 **n'est pas publiée** | Câble débranché, capteur mort |

`dropout` ne publie pas zéro : il ne publie **rien**. Une valeur nulle est une
mesure ; l'absence de mesure est une information différente.

## Seuils d'Excubia — pour calibrer vos profils

| Capteur | Nominal | Déclenche |
|---|---|---|
| `current` | < 5 A → `RUNNING` | 5–9 A → `PEAK` · ≥ 9 A → `OVERCURRENT` + ordre **CRITICAL** |
| `vibration` | ≤ 0.5 → `NORMAL` | 0.5–0.8 → `WARNING` · > 0.8 → `ANOMALY` + ordre **HIGH** |
| `tower` | ≤ 33 → vert, machine `RUNNING` | 34–66 → orange, `IDLE` · > 66 → rouge, `ERROR` + ordre |

Les profils par défaut de l'UI restent dans la colonne « Nominal » — c'est
l'anomalie injectée qui fait franchir le seuil, pas la ligne de base. Vérifié :
12 s de fonctionnement nominal → 0 ordre ; passage de `current` en `spike` →
11,27 A, ordre CRITICAL « Surconsommation detectee ».

## Fidélité : fixtures golden et test de contrat

Le simulateur est en TypeScript, le vrai edge en Python : rien n'empêche
structurellement les deux de diverger. La parade n'est pas de réutiliser le
code de l'edge (interdit), c'est de figer son trafic en **fixtures** et de
comparer.

- `api/test/fixtures/` — un fichier par payload, avec sa provenance.
- `api/src/contract/device-contract.ts` — **seul** endroit qui construit ce qui
  part sur le réseau.
- `api/src/contract/contract.spec.ts` — compare les deux. Une dérive devient un
  test rouge.

```bash
cd api && npm test
```

### ⚠️ Ces fixtures ne sont pas encore issues d'une capture réelle

Au moment de leur écriture, le broker du vrai Jetson était **injoignable**
(`192.168.1.40/.22/.30:1883`) — appareil éteint ou hors réseau. Elles sont donc
**dérivées du code** de `excubia-edge/app.py`, et marquées comme telles.

Quand l'appareil sera joignable, capturer **sans rien y déployer** :

```bash
mosquitto_sub -h <ip-du-jetson> -p 1883 -t 'excubia/#' -v | tee capture.log
```

Laisser tourner assez longtemps pour un heartbeat (30 s) et un événement
vision, remplacer les payloads dans `api/test/fixtures/`, relancer `npm test` :
les écarts détectés sont exactement ce que le simulateur doit corriger.

## Divergences assumées

**Topic des capteurs.** Le vrai edge publie la vision sur
`excubia/machines/{machine_name}/vision` — par **nom**. Le simulateur publie
sur `excubia/machines/{matricule}/{type}`. Depuis le lot flotte, Excubia résout
par matricule, et deux sociétés peuvent nommer une machine à l'identique : le
nom n'est pas une identité. Le repli par nom existe encore côté serveur, mais
s'appuyer dessus dans un outil neuf serait reconduire un défaut connu.

**Enrôlement.** Le vrai edge appelle encore `/machines/register` sans secret et
reçoit **401** — il est en retard sur le contrat serveur depuis le lot flotte.
Le simulateur suit le **contrat serveur** (`/jetsons/enroll` +
`x-enrollment-secret`) : reproduire le bug ne permettrait de tester rien du
tout. Le lot edge alignera l'appareil.

**Types jamais émis par le vrai edge.** L'appareil réel ne publie que
`heartbeat` et `vision`. `current`, `vibration`, `tower` et `fusion` sont
consommés par Excubia mais jamais produits par le device. Le simulateur les
émet — c'est tout son intérêt — mais leurs payloads sont validés contre le
**contrat serveur**, pas contre une capture.

## Hors périmètre

**Commandes device** (on/off, refresh, check-sensors). Il n'existe **aucun
canal** : Excubia ne publie jamais vers les boîtiers, et l'edge ne souscrit à
aucun topic (`loop_start()` sans `subscribe()` ni `on_message`). Simuler une
réponse à des commandes que personne n'envoie, sur un format inventé, serait
de la fiction. À ajouter quand le vrai canal existera, en suivant son protocole.

**Flux vision/caméra** au-delà du code d'erreur OCR.

**Durcissement production** : outil de développement local, sans
authentification.
