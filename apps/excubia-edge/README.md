# excubia-edge

Le code qui tourne sur le boîtier Jetson, en bord de ligne. FastAPI pour la
configuration et le flux caméra, publication MQTT pour la télémétrie.

**Port :** `8080`

```
excubia_edge/
├── app.py             FastAPI + publication MQTT
├── backend_client.py  enrôlement et appels serveur
├── camera_stream.py   flux caméra + OCR
├── config.py          configuration persistée
├── logger.py
└── ui/config.html     page de configuration du boîtier
infra/systemd/         unité excubia-edge.service
```

Structure aplatie en 2026-06 : `dashboard/` et `sensors/` ont laissé place à un
seul paquet Python `excubia_edge/`. Les documents qui citent
`apps/excubia-edge/dashboard/app.py` sont antérieurs.

## Démarrer

```bash
docker compose up -d          # rejoint le réseau externe excubia-network
# ou, en local :
pip install -r requirements.txt && python -m excubia_edge
```

**Le broker n'est plus ici.** mosquitto a rejoint le compose du serveur
(`apps/excubia-server/deploy/mosquitto.conf`). Ce compose se raccorde au réseau
partagé et résout `mosquitto` par nom de service — d'où `MQTT_HOST=mosquitto`
en conteneur, une IP seulement sur du matériel réel.

Variables : `EDGE_HOST/PORT`, `MQTT_HOST`, `MOSQUITTO_PORT`, `BACKEND_PORT`,
`DEVICE_ENROLLMENT_SECRET`, `EDGE_CORS_ALLOWED_ORIGINS`, `EDGE_LOG_LEVEL`.
Voir `.env.example`.

## Enrôlement

L'edge s'enrôle par `POST /jetsons/enroll` avec l'en-tête
`x-enrollment-secret`, comme [`apps/jetson-simulator`](../jetson-simulator/README.md).
Le secret vient de `DEVICE_ENROLLMENT_SECRET`, qui doit valoir celui du
serveur. **Sans cette variable, l'edge refuse d'enrôler** et le journalise ;
un secret faux donne un 401 du serveur, remonté tel quel à la page de
configuration.

Corps envoyé : `name`, `jetsonIp`, `sensors`, et `matricule` dès qu'Excubia en
a attribué un. Le `matricule` de la réponse est conservé dans `config.json`
(`machine_id`) : c'est lui qui nomme le topic heartbeat.

## Déploiement sur un boîtier réel

```bash
scp -r apps/excubia-edge/excubia_edge/ <user>@<jetson>:~/excubia-edge/
ssh <user>@<jetson> "sudo systemctl restart excubia-edge.service"
```

Le **matricule** flashé sur le boîtier est ce qui le lie à une machine : il
voyage dans le topic `excubia/machines/{matricule}/current`. Un matricule qui
ne correspond à aucune machine publie dans le vide, sans erreur nulle part.
