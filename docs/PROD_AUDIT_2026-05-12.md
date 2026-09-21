# Audit pré-production Excubia — 2026-05-12

> ⚠️ **Instantané daté — non maintenu.** Ce document décrit le projet à sa date. Pour l'état courant, voir [README.md](README.md).

> Pilote 3 machines, hardware ~$4000, client payant. Audit basé sur la lecture du code, pas du README.

---

## 🟢 Points forts majeurs

- **Sleep/Wake state machine avec audit trail complet** — 3 états visibles (SLEEPING / WAKE_PENDING / RECENTLY_WOKEN), traçabilité `sleepStartedBy/From`, `wakeMethod/By/At`, snooze +30/+60min, auto-timeout configurable via `Setting.wake.pendingTimeoutMinutes`. Le genre de modélisation qu'on n'arrive jamais à retrofit. Preuve : [schema.prisma:146-164](apps/excubia-server/prisma/schema.prisma#L146), [wake.service.ts](apps/excubia-server/src/wake/wake.service.ts).

- **WakeService cron gated par feature flag** — `WAKE_CRON_ENABLED=true` requis, le service warn explicitement à l'init si désactivé. Tu peux déployer sans risque et activer à froid après vérif. Preuve : [wake.service.ts:10-21](apps/excubia-server/src/wake/wake.service.ts#L10).

- **Verrou anti-doublon MQTT posé AVANT tout await** — `ticketLock[machine.id] = now` synchrone avant toute query. Évite la race classique "deux messages capteurs en 50ms créent deux tickets". L'idée est juste. (Limite : in-memory, voir 🟡.) Preuve : [mqtt-gateway.service.ts:317-337](apps/excubia-server/src/mqtt-gateway/mqtt-gateway.service.ts#L317).

- **Camera stream Jetson avec reconnect robuste** — `last_frame_time` + release/reopen après 3s sans frame + compteur de tentatives. La caméra USB qui se déco/reco est le hardware le plus capricieux d'une usine, c'est le point qu'il fallait blinder en premier. Preuve : [camera_stream.py:51-77](apps/excubia-edge/dashboard/camera_stream.py#L51).

- **Confirmation par mot de passe re-vérifiée côté serveur sur actions destructives** — suppression user/machine/règle/fiche → `/auth/verify-password` (pas de bypass devtools possible côté backend). Bonne intuition produit pour des actions à 3h du matin. Preuve : [auth.controller.ts:19-29](apps/excubia-server/src/auth/auth.controller.ts#L19), [App.tsx:2226-2236](apps/excubia-dashboard/src/App.tsx#L2226).

## 🔴 Points faibles critiques

- **Auth est cosmétique : passwords en clair + JWT secret hardcodé + ZÉRO guard**
  - Impact prod : n'importe qui sur le réseau de l'usine peut `curl http://server:3001/users` et récupérer tous les comptes (login + password). Faire `curl -X DELETE /machines/<id>` sans token. Cliquer dans l'admin du dashboard avec un compte technicien et accéder à tout. La page "Santé Système" est gatée par `fixtronix2026` comparé en JS côté navigateur.
  - Preuve : [auth.service.ts:15](apps/excubia-server/src/auth/auth.service.ts#L15) (`user.password !== password`), [auth.module.ts:9](apps/excubia-server/src/auth/auth.module.ts#L9) (`secret: 'excubia-secret-key-2026'`), aucun `@UseGuards` dans tout `apps/excubia-server/src/`, [App.tsx:4310](apps/excubia-dashboard/src/App.tsx#L4310) (`HEALTH_PASSWORD = 'fixtronix2026'`).
  - Effort : **M** (2-3 jours pour bcrypt migration + JwtStrategy + JwtAuthGuard global + RolesGuard sur ~30 routes).

- **L'architecture MQTT ne scale PAS à 3 Jetsons**
  - Impact prod : le pilote 3 machines suppose 3 Jetsons. Le tunnel `ssh -L 1885:localhost:1883 hamdi@192.168.10.13` hardcode UNE IP. Le backend connecte à UN broker (`mqtt://localhost:1885`). Le broker docker-compose côté serveur (`mqtt: eclipse-mosquitto:2`) existe mais n'est JAMAIS utilisé : les Jetsons publient sur leur propre broker localhost. Soit chaque Jetson publie au broker du serveur (et tu actives ce qui dort dans docker-compose), soit tu fais N tunnels — mais dans tous les cas, le code actuel n'est pas branché.
  - Preuve : [scripts/start-excubia.sh:13](scripts/start-excubia.sh#L13), [mqtt-gateway.service.ts:18](apps/excubia-server/src/mqtt-gateway/mqtt-gateway.service.ts#L18), [deploy/docker-compose.yml:22-31](deploy/docker-compose.yml#L22), [app.py:589,931](apps/excubia-edge/dashboard/app.py#L589) (Jetson publie sur `localhost:1883`).
  - Effort : **M** (réorienter les Jetsons vers le broker serveur via env `MQTT_URL`, retirer le tunnel, mettre des creds MQTT — 2-3 jours).

- **MQTT QoS 0 par défaut + clean_session : perte silencieuse de capteurs à chaque redéploiement backend**
  - Impact prod : aucun paramètre QoS, retain, clean_session, ni session persistante dans le code (grep négatif). À chaque `npm run start:dev` qui recharge, les messages publiés pendant les 2-5 secondes de coupure sont jetés. En prod, chaque déploiement = trou aveugle dans les données capteur. Pas catastrophique au pilote, devient grave pour les KPIs et la fiabilité analytics.
  - Preuve : aucune occurrence de `qos|clean_session|will\.` dans le code (greppé). [mqtt-gateway.service.ts:23](apps/excubia-server/src/mqtt-gateway/mqtt-gateway.service.ts#L23) (`subscribe('excubia/#', cb)` sans options).
  - Effort : **S** (QoS 1 sur publish/subscribe + clean_session=false côté Jetson + clientId stable, ½ journée — combine avec le point précédent).

- **Edge sans buffer offline : panne réseau = perte sèche**
  - Impact prod : si le Jetson perd le réseau (ce qui arrive — un chariot élévateur qui débranche un câble, un switch qui reboot, un wifi qui flap), `paho-mqtt.publish()` met le message dans une queue mémoire qui meurt au redémarrage de l'app. Aucun store local SQLite, aucun fallback fichier. 1h offline = 1h d'events disparus → KPIs faux, alertes manquées, OCR codes erreur perdus.
  - Preuve : [app.py:931](apps/excubia-edge/dashboard/app.py#L931) (`client.publish(...)` direct, pas de queue persistante), [camera_stream.py](apps/excubia-edge/dashboard/camera_stream.py) (pas de fallback disque).
  - Effort : **L** (SQLite local + worker de re-publish à la reconnexion + idempotence côté backend — 1 semaine bien faite).

- **MinIO bucket public-read avec creds hardcodés**
  - Impact prod : chaque photo prise par un tech avec son téléphone (donc potentiellement intérieur machine, écran HMI avec données client, défaut visible) est uploadée vers MinIO et l'URL `http://server:9000/excubia/uploads/...` est publique en lecture. Pour un client industriel, c'est un risque secret-industriel/RGPD réel. L'URL est obscure mais pas secrète (logs, captures, partages WhatsApp...).
  - Preuve : [upload.service.ts:14-35](apps/excubia-server/src/upload/upload.service.ts#L14) (creds `excubia/excubia2026` + policy `s3:GetObject` Allow `*`).
  - Effort : **M** (bucket privé + presigned URLs + proxy d'auth dans NestJS — 2 jours).

- **Zéro observabilité : 31 `console.log` vs 0 logger structuré**
  - Impact prod : quand l'escalade ne part pas à 3h du matin, tu as un terminal qui défile sur le serveur, pas grep-able, pas timestamp-é proprement, pas exporté ailleurs. Tu te connectes en SSH, tu lances `journalctl -u excubia-server -f` et tu pries pour reproduire. Pas de healthcheck endpoint exploitable (`/analytics/health` est gated par un mot de passe admin client-side), pas de métriques exposées, pas d'alerting. Grafana est dans docker-compose mais aucune datasource provisionnée, aucune dashboard.
  - Preuve : grep `console.log|console.error|console.warn|Logger` → 31 occurrences (toutes `console.*` sauf 2 dans WakeService), [analytics.controller.ts:8](apps/excubia-server/src/analytics/analytics.controller.ts#L8) (health endpoint), [deploy/docker-compose.yml:45-52](deploy/docker-compose.yml#L45) (Grafana sans config).
  - Effort : **M** (NestJS Logger global avec pino + endpoint `/healthz` simple + `prom-client` métriques basiques + 1 dashboard Grafana — 2-3 jours).

- **`assignedAt` n'est jamais persisté → tous les KPIs MTTR sont mathématiquement faux**
  - Impact prod : les PDF/Excel exportés au client affichent "Temps d'attente : X min" et "Temps de réparation : Y min" calculés depuis un champ `t.assignedAt` qui n'existe pas dans le schéma. Le code cast `(t as any).assignedAt` qui retourne `undefined` → fallback `t.createdAt` → temps d'attente toujours = 0, temps de réparation = durée totale. Tu factures des analytics qui mentent.
  - Preuve : [schema.prisma:179-224](apps/excubia-server/prisma/schema.prisma#L179) (pas de champ `assignedAt`), [tickets.service.ts:35-40](apps/excubia-server/src/tickets/tickets.service.ts#L35) (pas d'écriture), [App.tsx:3561-3563](apps/excubia-dashboard/src/App.tsx#L3561) (calcul cassé), [App.tsx:2941-3120](apps/excubia-dashboard/src/App.tsx#L2941) (PDF qui s'appuie dessus).
  - Effort : **S** (1 champ Prisma + 1 ligne service + 1 migration, ½ journée).

## 🟡 Risques significatifs

- **Aucun index sur les colonnes chaudes** — `Event(machineId, createdAt)`, `Ticket(machineId, status)`, `Ticket(errorCode)`. Greppé : 0 `@@index` dans `schema.prisma`. À 3 machines × N capteurs × jours de retention = millions de rows. Le `findAll` machines avec `include: { tickets: true, events: true }` ([machines.service.ts:9-12](apps/excubia-server/src/machines/machines.service.ts#L9)) appelé au montage du dashboard va planter en latence. Postgres tient à 10k rows, souffre à 100k, meurt à 1M sans index.

- **WebSocket broadcast everything-to-everyone** — `this.server.emit('event:new', event)` envoie chaque tick capteur à TOUS les clients connectés (dashboard admin + tous les techs mobile + autres dashboards ouverts). Aucun filtrage par zone côté broadcast (sauf wake events). Pour 3 machines et 5 techs, ça tient. Pour 50 machines, ça sature la bande passante.
  Preuve : [events.gateway.ts:25-39](apps/excubia-server/src/mqtt-gateway/events.gateway.ts#L25).

- **Pas de Dockerfile, pas de systemd unit, pas de CI/CD dans le repo** — le déploiement est manuel (`git pull && npm install && npm run build && pm2 restart ?`). Pas de rollback documenté, pas de procédure d'update sans downtime, pas de reproductibilité depuis git. README mentionne `systemctl restart excubia-dashboard.service` mais l'unit n'est pas versionnée. Tu déploies "à la main" et seul toi sais comment.
  Preuve : find sur `Dockerfile|*.service|.github|.gitlab-ci` → vide.

- **Hard delete partout + FK sans cascade** — seule la relation `JetsonHeartbeat → Machine` a `onDelete: Cascade` ([schema.prisma:348](apps/excubia-server/prisma/schema.prisma#L348)). Toutes les autres : `Ticket`, `Event`, `EscalationNotification`, `ReinforcementRequest`, `DowntimeAlert` n'ont pas de cascade. Conséquences : (a) supprimer une machine plante avec une contrainte FK quand il y a des tickets ; (b) `EscalationService.deleteRule` fait le ménage manuellement mais `MachinesService.delete` ne le fait pas. Et puis : aucun soft-delete, aucune trace de qui a supprimé quoi.

- **Aucun backup, aucune politique de rétention** — pas de cron de `pg_dump`, pas de réplication MinIO, pas de doc "comment je restaure après un drame". Les `excubia_db`/`excubia_minio` volumes Docker sont locaux à l'hôte. Si le serveur prod meurt, tout est perdu. Pour un client payant, c'est un sujet à clarifier au contrat.

## 🎯 Top 3 actions avant pilote

**Ordre = niveau de blocage (du plus bloquant au moins).**

1. **MQTT architecture cohérente + QoS 1 + edge buffer offline** *(7-10 jours)*.
   Sans ça, le pilote 3 Jetsons ne marche PAS au sens littéral (le code actuel ne sait connecter qu'à 1 broker via tunnel hardcodé), et chaque coupure réseau = perte sèche de données pour le client. C'est le seul point qui *empêche techniquement* le pilote. Tout le reste est de la sécurité/conformité, qui peut éventuellement passer si tu négocies l'air-gap réseau avec le client.

2. **Auth complète : bcrypt + JWT env + JwtAuthGuard global + RolesGuard** *(3 jours)*.
   Le pilote a 4 rôles (ADMIN/SUPERVISOR/CONTROLLER/TECHNICIAN) et l'UI cache déjà les boutons selon le rôle, mais le backend ne valide rien. Aujourd'hui, un technicien qui ouvre F12 peut activer le menu admin et supprimer des machines. Si l'usine est sur réseau cloisonné, ce risque est interne (vol/sabotage). Sinon, c'est game over. Effort raisonnable : la structure NestJS rend ça mécanique.

3. **Observabilité minimale + correction `assignedAt`** *(2-3 jours combinés)*.
   Logger structuré (pino) + `/healthz` propre + 1 dashboard Grafana "EXCUBIA prod" (uptime backend, MQTT connecté, dernière message reçu, tickets ouverts, Jetsons offline). Sans ça, tu vas passer ton week-end à debugger en SSH. Et tant qu'on est dans la base : ajouter `Ticket.assignedAt` + l'écrire dans `assign()`. Sans ça, les analytics que tu vends au client sont fausses.

**Pourquoi cet ordre :** (1) bloque techniquement le pilote ; (2) bloque légalement/commercialement ; (3) ne bloque pas mais te coûte ton temps post-déploiement. Si je te laisse partir avec uniquement (1), tu reviens dans 2 semaines en disant "je ne sais pas pourquoi ça marche pas, j'ai pas de logs".

## ❓ Questions critiques pour Hamdi

1. **MQTT broker : centralisé serveur ou décentralisé Jetson ?** Le code parle des deux. Tu choisis (a) **broker docker du serveur, Jetsons publient en TLS+auth** ou (b) **broker local sur chaque Jetson, serveur s'abonne via N tunnels SSH** ? Sans réponse, je ne peux pas livrer le point 1 du Top 3.

2. **Réseau client : air-gap (LAN usine fermée) ou exposé internet ?** Si air-gap réel, certains 🔴 deviennent acceptables au pilote (auth basique, MinIO ouvert sur le LAN). Si exposé internet, on parle TLS partout, signed URLs, et l'auth devient bloquante.

3. **Acceptes-tu d'exiger un `Ticket.assignedAt` qui mette à jour les analytics ?** C'est 1 ligne mais ça change rétroactivement les KPIs déjà affichés ; le client va voir "ah tiens, les chiffres bougent". OK pour communiquer un "correctif analytics V1.1" ?

4. **Tolérance offline du Jetson : combien de temps ?** 5min = on s'en remet à la queue paho-mqtt + clean_session=false (1 jour de dev). 1h = SQLite local (3-5 jours). 24h+ = SQLite + politique de purge + idempotence backend solide (1+ semaine). Le contrat avec le client doit fixer ce SLA.

5. **Backup : qui le fait et où ?** Tu prends à ta charge (cron `pg_dump` + rclone vers ton S3 personnel) ou le client doit fournir une cible de backup ? Question contractuelle avant signature, pas après.

---

*Audit basé sur lecture du code uniquement. Aucun fichier modifié. Décisions attendues pour démarrer.*
