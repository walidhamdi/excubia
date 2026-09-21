# Sécurité — authentification, API, temps réel

Ce document décrit ce qui protège Excubia : le cycle de vie des sessions, les
défenses contre la force brute, la surface HTTP, et l'authentification du temps
réel. Il décrit **l'état du code**, pas une intention.

---

## 1. Les deux jetons

```
        ┌────────── POST /auth/login (email + mot de passe) ──────────┐
        │                                                             ▼
   ┌────┴─────┐                                            ┌──────────────────┐
   │  Client  │◄──── accessToken (15 min) ─────────────────┤     Serveur      │
   │          │◄──── refreshToken (7 j) ───────────────────┤                  │
   └────┬─────┘                                            └────────┬─────────┘
        │                                                           │
        │  Authorization: Bearer <access>                           │  vérifie la
        │  ─────────────────────────────────────────────────────►   │  signature,
        │                                                           │  RECHARGE le
        │  ◄──── 401 quand l'access a expiré ────────────────────    │  compte en base
        │                                                           │
        │  POST /auth/refresh { refreshToken }                      │
        │  ─────────────────────────────────────────────────────►   │  consomme l'ancien,
        │  ◄──── nouvel access + NOUVEAU refresh ────────────────    │  émet le suivant
        │                                          (même famille)    │
```

| | Access token | Refresh token |
|---|---|---|
| Nature | JWT signé HS256 | 32 octets aléatoires, opaques |
| Durée | **15 min** | **7 jours** |
| Stockage serveur | aucun | **haché SHA-256** dans `RefreshToken` |
| Révocable | **non** | **oui**, à tout instant |
| Vérification | signature seule, aucun accès base | lecture + consommation en base |
| Donne accès à | toute l'API | **rien**, sauf obtenir un access |

L'access token n'est pas révocable : rien n'est consulté à sa vérification,
c'est le prix de sa rapidité. **Sa durée est donc exactement la fenêtre pendant
laquelle un jeton volé reste utilisable** — d'où 15 minutes, et d'où le refus de
démarrer si `JWT_ACCESS_EXPIRES_IN` est exprimé en heures ou en jours.

Le refresh token est stocké **haché** : une fuite de la table ne livre aucune
session utilisable. Le hachage est un SHA-256 et non un bcrypt — bcrypt est lent
exprès pour rendre coûteuse la force brute sur un secret *choisi par un humain*,
donc pris dans un espace minuscule ; ici l'espace fait 2²⁵⁶ et le coût bcrypt ne
ferait que ralentir chaque rafraîchissement légitime.

### Les permissions ne voyagent jamais dans le jeton

Le contenu du JWT (`id`, `role`, `companyId`) est **purement informatif**.
`JwtAuthGuard` recharge le compte depuis la base à **chaque requête**. Un compte
désactivé, rétrogradé ou changé de société perd ses droits immédiatement, sans
attendre l'expiration.

---

## 2. Rotation et détection de vol

Chaque rafraîchissement **consomme** le refresh token et en émet un nouveau
dans la même **famille** (tous les jetons issus d'un même login).

Conséquence : un token consommé qui ressert signifie qu'il en existe une copie.

```
   login ──► R1 ──rotation──► R2 ──rotation──► R3        (famille F, saine)

   login ──► R1 ──rotation──► R2                          le voleur a copié R1
                    │
                    └── R1 rejoué ──►  RÉUTILISATION DÉTECTÉE
                                       toute la famille F est révoquée
                                       R2 tombe aussi
```

**On ne peut pas savoir si c'est le voleur ou la victime qui présente la copie.**
Révoquer la famille entière est la seule réaction sûre : le voleur perd l'accès,
la victime est déconnectée — et c'est ce qui la prévient.

La consommation est **atomique** (`UPDATE … WHERE tokenHash = ? AND revokedAt IS
NULL`) : sur deux requêtes concurrentes portant le même jeton, la base garantit
qu'exactement une gagne.

> **Conséquence côté client.** Deux rafraîchissements simultanés avec le même
> jeton seraient traités comme un vol. C'est pourquoi le renouvellement est **à
> vol unique** dans `services/session.ts` (dashboard) et
> `services/session.ts` (mobile) : dix requêtes qui expirent ensemble
> déclenchent **un** rafraîchissement et attendent le même résultat. Cette file
> d'attente n'est pas une optimisation — elle empêche l'application de se
> déconnecter toute seule.

### Fermer une session

| Geste | Effet |
|---|---|
| `POST /auth/logout` | révoque la **famille** du jeton présenté (pas seulement la feuille : le client détient peut-être déjà son successeur) |
| `POST /auth/logout-all` | révoque **toutes** les familles du compte |
| `POST /auth/change-password` | révoque tout, y compris la session en cours |
| Réinitialisation par un admin (`PUT /users/:id`) | révoque tout pour le compte visé |

Les jetons révoqués sont conservés **30 jours après expiration** puis purgés
(cron 3 h). Ils permettent de répondre « ce jeton a bien été révoqué le 3, pour
réutilisation » lors d'une enquête.

---

## 3. Mots de passe

- **bcrypt, coût 12.** Le salage est **intégré** à bcrypt — `hash()` tire un sel
  aléatoire et l'inscrit dans la chaîne produite. Il n'y a aucun sel à gérer.
- **Remontée de coût transparente** : un hache produit au coût 10 est rehaché au
  coût 12 à la prochaine connexion réussie, moment où le clair est disponible.
  Aucune réinitialisation.
- **Politique** (création et changement, jamais la connexion) : **12 caractères
  minimum**, au moins 4 caractères différents. La longueur prime sur la
  « complexité » : imposer majuscule + chiffre + symbole produit surtout des
  `Password1!`.
- **Le chemin texte clair est supprimé.** La migration paresseuse du batch 2
  était terminée (0 ligne non-bcrypt en base). Sa branche `stocké === saisi`
  n'était pas que du code mort : elle authentifiait en clair toute valeur sans
  préfixe bcrypt, y compris une valeur posée un jour par un `UPDATE` SQL direct.
- **Changer son mot de passe exige l'actuel**, même authentifié : sinon un access
  token volé permettrait de s'approprier définitivement le compte.

---

## 4. Anti brute-force

Deux mécanismes distincts, qui ne font pas le même travail.

### Verrouillage progressif — `LoginAttemptRegistry`

| Échecs | Verrou |
|---|---|
| 1 à 4 | aucun |
| 5 | 30 s |
| 6 | 2 min |
| 7 et au-delà | 15 min |

Deux compteurs **indépendants** : par **compte** (force brute sur une cible
connue) et par **IP** (balayage de nombreux comptes). Le compteur par compte seul
laisserait passer la pulvérisation — un essai sur mille comptes ne déclenche
jamais de verrou par compte.

Le verrou est consulté **avant** toute vérification bcrypt : un compte verrouillé
ne doit pas coûter un hachage, sinon le verrou devient lui-même le levier de déni
de service qu'il est censé empêcher.

**En mémoire, pas en base** — c'est un choix : un verrou est éphémère par nature,
et écrire en base à chaque échec offrirait à l'attaquant une écriture disque
gratuite par requête. La **trace**, elle, persiste dans `AuthAuditLog`.

Une série interrompue plus de 15 minutes repart de zéro. Un succès efface le
compteur du **compte**, jamais celui de l'IP — sinon un attaquant disposant d'un
compte valide s'en servirait de remise à zéro entre deux salves.

### Plafond de débit — `@nestjs/throttler`

| Compartiment | Limite |
|---|---|
| `default` (toute l'API) | 300 req/min |
| `auth` (`/auth/login`, `/auth/refresh`, `/auth/change-password`, `/auth/verify-password`) | 60 req/min |

Le plafond porte sur l'**IP**, et une usine sort par **une** adresse publique :
trente tablettes derrière le même NAT partagent le compteur. À 10/min, la onzième
personne d'une relève d'équipe se verrait refuser une connexion parfaitement
légitime — le premier essai de ce lot l'a montré en verrouillant sa propre suite
de tests. La force brute reste bornée bien plus bas par le verrou par IP.

Le `ThrottlerGuard` passe **avant** `JwtAuthGuard` : une salve non authentifiée
doit être arrêtée sans coûter une vérification de jeton ni un accès base.

### Pas d'énumération de comptes

`/auth/login` répond **exactement la même chose** pour un email inconnu et pour
un mot de passe faux. Et pour un email inconnu, le serveur compare quand même
contre un haché factice : sans ce leurre, un email inexistant répondrait en ~1 ms
là où un email connu répondrait en ~250 ms, et **le temps de réponse
énumérerait** les comptes que le message uniforme protège.

### Journal — `AuthAuditLog`

`login.success` · `login.failure` · `login.locked` · `token.refresh` ·
`token.reuse-detected` · `logout` · `logout-all` · `password.changed`

Les colonnes d'identité sont **dénormalisées** (`email` copié, `userId` sans clé
étrangère) : un journal dont les lignes disparaissent avec le compte qu'elles
accusent n'est pas un journal. Une tentative sur un email inexistant se trace
aussi.

---

## 5. Surface API

### En-têtes — `helmet`

Enregistré comme middleware **d'`AppModule`**, pas dans `bootstrap()`. Un
middleware de sécurité branché dans `bootstrap()` ne couvre que ce chemin de
démarrage : les tests e2e tournaient sans aucun en-tête et l'auraient prouvé par
un test vert. C'est le test e2e de ce lot qui l'a révélé.

`contentSecurityPolicy` est désactivé (API JSON, aucune page servie) ;
`crossOriginResourcePolicy` est relâché pour que le dashboard, servi depuis une
autre origine, puisse lire les réponses.

### CORS

`CORS_ORIGINS` — liste blanche, séparée par des virgules. S'applique aussi au
handshake socket.io.

| Contexte | Comportement |
|---|---|
| **Production** | **exactement** la liste — rien d'autre. Liste vide ⇒ le serveur **refuse de démarrer** |
| **Développement** | la liste **+ toute origine locale** : `localhost`, `127.0.0.1`, `[::1]`, et les plages privées `10.x`, `192.168.x`, `172.16–31.x`, sur n'importe quel port |
| Requête **sans en-tête `Origin`** | acceptée dans les deux cas — mobile natif, `curl`, sonde de santé |

**Pourquoi la souplesse en développement.** Les serveurs de développement
changent de port sans prévenir : Vite prend 5174 si 5173 est occupé, Expo sert
le web sur 8081 (19006 avant le SDK 49), Storybook sur 6006. Les inscrire un par
un dans un `.env` est un travail sans fin — et cela ne protège de rien : sur un
poste de développement, l'attaquant hypothétique est déjà sur la machine.

Le déclencheur concret : l'application **mobile** servie sur `localhost:8081`
recevait un préflight **sans** `Access-Control-Allow-Origin` et ne pouvait plus
se connecter. Avant ce lot, `app.enableCors()` nu laissait tout passer — c'était
donc bien une régression introduite ici.

La **passerelle WebSocket applique exactement la même règle** : le socket ne doit
être ni plus ouvert que l'API (porte entrebâillée à côté de celle qu'on ferme),
ni plus fermé (temps réel coupé pour un client dont l'HTTP passe).

Auparavant `app.enableCors()` nu répondait `Access-Control-Allow-Origin: *` :
n'importe quelle page ouverte dans le navigateur d'un utilisateur connecté
pouvait appeler l'API et **lire** la réponse.

### Validation des entrées

Toutes les routes à corps passent par `@ValidatedBody(schema)` — un pipe adossé à
**Joi**, déjà installé et déjà utilisé pour valider l'environnement au démarrage.
`ValidationPipe` de Nest exigerait `class-validator` + `class-transformer`, deux
dépendances de plus que ce lot n'autorise pas.

| Garantie attendue | Équivalent Joi |
|---|---|
| `whitelist` | `stripUnknown` |
| `forbidNonWhitelisted` | `unknown(false)` — **le défaut**, conservé |
| `transform` | `convert: true` |

**Un champ inconnu est refusé, pas retiré en silence.** C'est ce qui ferme
l'affectation de masse. Exemple réel trouvé à l'audit : `PUT /knowledge/:id`
passait son corps entier à Prisma, et `TenantPrisma` borne le `where` d'une
modification mais **n'inspecte jamais le `data`** — un `CLIENT_ADMIN` pouvait
envoyer `{ "companyId": "<autre société>" }` et pousser sa fiche chez un autre
client.

`companyId` n'apparaît que dans les schémas de **création**, là où un
`SUPER_ADMIN` doit désigner une société cible. Partout ailleurs son absence du
schéma **est** la protection.

`validation-coverage.spec.ts` échoue si un `@Body()` nu réapparaît.

### Erreurs assainies

`AllExceptionsFilter` : toute exception non-HTTP devient
`500 { message: "Erreur interne du serveur" }`, la cause et sa pile partant dans
les journaux serveur. Le message d'une erreur de pilote base cite la requête,
parfois l'hôte ; une erreur de système de fichiers cite un chemin absolu.

---

## 6. Temps réel

Le handshake exige un JWT valide, vérifié avec **les mêmes options** que l'HTTP
(`jwt-options.ts` — algorithme unique, `issuer`, `audience`). Le compte est
**rechargé en base**. Sans jeton valide : `auth:error` puis déconnexion.

### Cloisonnement

| Rôle | Room |
|---|---|
| Tenant | `company:<id>` — fixée par le compte, aucun message ne peut la déplacer |
| `SUPER_ADMIN`, « Toutes » | `platform` |
| `SUPER_ADMIN`, société choisie | `company:<id>` |
| Technicien mobile | + `company:<id>:zone:<zone>` |

Toute émission passe par `broadcast(companyId, …)` : **l'appelant doit fournir la
société**, il ne peut pas l'omettre silencieusement.

Le sélecteur de société d'un `SUPER_ADMIN` pilote désormais le **flux**, pas
seulement l'affichage. Auparavant la room `platform` portait le trafic de toutes
les sociétés et le dashboard tamisait — la donnée traversait le réseau avant
d'être filtrée dans le navigateur. Un filtrage côté client n'est pas un filtrage.

### Le socket ne survit pas à son jeton

Le handshake n'était vérifié **qu'une fois**. Une connexion ouverte avec un jeton
de 24 h restait alimentée 24 h, même si le compte était désactivé la minute
suivante. Avec des access tokens de 15 minutes, un socket aurait survécu à 96
expirations.

- **(A)** le client émet `auth:refresh` après chaque renouvellement ; le serveur
  **revérifie l'identité** (pas seulement l'échéance) et repousse le terme. Un
  changement de société fait changer de room ; un compte désactivé est éjecté.
- **(B)** un balayage serveur (30 s, marge de 30 s) ferme ce qui n'a pas été
  rafraîchi.

A seul dépendrait de la bonne volonté du client ; B seul laisserait une minute de
sursis.

---

## 7. Rotation du `JWT_SECRET`

Le secret signe les access tokens. Le changer **invalide immédiatement tous les
access tokens en vol** ; les refresh tokens, eux, ne sont pas signés — ils
survivent.

```bash
# 1. Générer
openssl rand -base64 48

# 2. Remplacer JWT_SECRET dans .env

# 3. Redémarrer le serveur
```

**Effet observé** : chaque client reçoit un 401 à sa requête suivante, appelle
`/auth/refresh` (qui ne dépend pas du secret), obtient un access token signé avec
le nouveau secret et **continue sans que l'utilisateur voie quoi que ce soit**.
Les sockets sont coupés puis rouverts.

Pour **forcer** une reconnexion complète (compromission avérée) :

```sql
UPDATE "RefreshToken"
SET "revokedAt" = NOW(), "revokedReason" = 'secret-rotated'
WHERE "revokedAt" IS NULL;
```

Le serveur refuse de démarrer si le secret fait moins de 32 caractères, ou s'il
vaut la valeur historique `excubia-secret-key-2026`.

---

## 8. Ce que ce lot ne couvre pas

| | État |
|---|---|
| MQTT (identifiants, ACL) | **hors périmètre** — lot edge, comme convenu |
| Cookie httpOnly pour le dashboard | non retenu : ouvrirait le CSRF, imposerait CORS + `credentials`, casserait le handshake socket.io cross-origin, et laisserait le mobile en Bearer — deux flux d'auth à maintenir. À rouvrir comme lot dédié. |
| Persistance du jeton sur mobile | l'app n'a aucune dépendance de stockage ; la session vit en mémoire. Rien à voler au repos, reconnexion à chaque démarrage à froid. |
| `DELETE /repair-orders/:id` et `/tickets/:id` | **existent encore**. Aucun front ne les appelle. Leur retrait était la question ② du lot RBAC v2, restée sans réponse. |
| Révocation immédiate d'un compte sur socket ouvert | prend effet à la prochaine expiration d'access token (≤ 15 min) — même borne que l'HTTP. |

---

Voir aussi : [multi-tenant.md](multi-tenant.md) (isolation des données),
[escalation.md](escalation.md), [liveness.md](liveness.md).
