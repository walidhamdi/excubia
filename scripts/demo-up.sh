#!/usr/bin/env bash
# ============================================================================
# Excubia — demo-up
#
# Monte la demonstration complete : un defaut injecte dans le simulateur
# ressort en ordre de reparation dans le tableau de bord et sur le mobile.
#
#   docker    postgres + mosquitto + minio   (apps/excubia-server/docker-compose.yml)
#   ml        sidecar de scoring    :8001    (apps/excubia-ml/docker-compose.yml)
#   backend   NestJS dev            :3001    logs $LOG_DIR/excubia-backend.log
#   dashboard Angular dev           :4201    logs $LOG_DIR/excubia-dashboard.log
#   sim-api   NestJS + SQLite       :3100    logs $LOG_DIR/excubia-sim-api.log
#   sim-web   Angular               :4200    logs $LOG_DIR/excubia-sim-web.log
#
# Difference avec dev-up.sh : celui-ci sert le DEVELOPPEMENT (build + preview,
# pas de simulateur). Celui-la sert la DEMONSTRATION — serveurs de dev pour le
# rechargement a chaud, et surtout le simulateur, qui remplace le materiel.
# Les boitiers Jetson reels (192.168.1.22/.30/.40) sont injoignables ; sans
# simulateur il n'y a aucune telemetrie, donc aucun ordre, donc aucune demo.
#
# Idempotent : relancable sans rien casser, les composants deja up sont
# detectes et non redemarres.
# Arret : ./scripts/dev-down.sh (+ ce script indique les PID a tuer).
# ============================================================================
set -euo pipefail

# Le mobile (Expo) est le plus lourd a demarrer et le moins souvent utile :
# il s'enleve, il ne s'ajoute pas.
WITH_MOBILE=1
for arg in "$@"; do
  case "$arg" in
    --no-mobile) WITH_MOBILE=0 ;;
    -h|--help) echo "usage: demo-up.sh [--no-mobile]"; exit 0 ;;
    *) echo "option inconnue : $arg"; exit 2 ;;
  esac
done

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LOG_DIR="${EXCUBIA_LOG_DIR:-/tmp}"

c_ok()   { printf '  \033[32m✓\033[0m %s\n' "$*"; }
c_skip() { printf '  \033[33m·\033[0m %s\n' "$*"; }
c_fail() { printf '  \033[31m✗\033[0m %s\n' "$*"; }
c_head() { printf '\n\033[1m▶ %s\033[0m\n' "$*"; }

port_up() { ss -tlnp 2>/dev/null | grep -q ":$1 "; }

# Demarre un service en arriere-plan et attend qu'il prenne son port.
# Sans cette attente, les etapes s'empilent et l'echec remonte a la mauvaise :
# le tableau de bord « ne marche pas » alors que c'est le backend qui n'a
# jamais demarre.
start_bg() { # <nom> <port> <repertoire> <log> <commande...>
  local name=$1 port=$2 dir=$3 log=$4; shift 4
  if port_up "$port"; then c_skip "$name deja up sur :$port"; return 0; fi
  : > "$log"
  # `setsid` + `</dev/null` + `&` DANS le sous-shell : les trois sont
  # necessaires et chacun corrige un symptome different.
  #   - sans `setsid`, le service reste dans le groupe de processus du script,
  #     bash l'attend, et le script ne rend jamais la main ;
  #   - sans `</dev/null`, il herite du stdin du script ;
  #   - sans `&` a l'interieur des parentheses, le sous-shell attend son fils.
  # Symptome observe sans eux : le simulateur demarrait correctement et
  # `demo-up.sh` restait bloque en `do_wait`.
  ( cd "$dir" && setsid "$@" </dev/null >"$log" 2>&1 & echo $! > "$log.pid" )
  local pid; pid=$(cat "$log.pid")
  for _ in $(seq 1 60); do port_up "$port" && break; sleep 1; done
  if port_up "$port"; then
    c_ok "$name up sur :$port (pid $pid, log: $log)"
  else
    c_fail "$name n'a pas pris :$port — 20 dernieres lignes de $log :"
    tail -20 "$log"; return 1
  fi
}

DOCKER=""
if docker info >/dev/null 2>&1; then DOCKER="docker"
elif sudo -n docker info >/dev/null 2>&1; then DOCKER="sudo docker"
else
  echo "⚠  docker demande sudo sans credential en cache. Lancer 'sudo -v' puis reessayer."
  exit 1
fi

# ---- 1. infra --------------------------------------------------------------
c_head "1/7  Infra docker (postgres + mosquitto + minio)"
cd "$ROOT/apps/excubia-server"

# Les cinq composes declarent ce reseau `external: true`. Docker refuse de
# demarrer tant qu'il n'existe pas, et aucun script ne le creait : c'etait le
# premier echec sur toute machine neuve.
$DOCKER network create excubia-network >/dev/null 2>&1 \
  && c_ok "reseau excubia-network cree" \
  || c_skip "reseau excubia-network deja present"

# Services nommes un par un : `up -d` tout court demarrerait aussi `backend`,
# qui publie :3001 et entrerait en conflit avec le processus node de l'hote.
$DOCKER compose up -d postgres mosquitto minio redis redis-queue >/dev/null
c_ok "postgres + mosquitto + minio + redis + redis-queue"

for _ in $(seq 1 30); do
  $DOCKER exec excubia-postgres pg_isready -U excubia -d excubia >/dev/null 2>&1 && break
  sleep 1
done
$DOCKER exec excubia-postgres pg_isready -U excubia -d excubia >/dev/null 2>&1 \
  && c_ok "postgres accepte les connexions" \
  || { c_fail "postgres muet apres 30 s"; exit 1; }

# ---- 2. schema + seed ------------------------------------------------------
c_head "2/7  Schema + donnees de demonstration"
npx prisma generate >/dev/null 2>&1 && c_ok "client prisma genere"
npx prisma migrate deploy >/dev/null && c_ok "migrations appliquees"
# Le seed est idempotent et porte les trois choses sans lesquelles la demo
# n'existe pas : walid-01 en mode ACTIVE, un technicien assigne, et une
# politique d'escalade. Sans la politique, l'ordre est REFUSE, pas seulement
# non notifie.
npx prisma db seed 2>&1 | sed 's/^/     /'

# ---- 3. sidecar ML ---------------------------------------------------------
#
# AVANT le backend, et l'ordre est la correction, pas un detail : le backend
# lit la version du modele UNE fois, au demarrage (`MlScoringService.
# onModuleInit`). Demarre avant le sidecar, il retenait `unknown`, ne trouvait
# aucune baseline sous cette version, et MA-SK-02 ecrivait ses fenetres en
# BOOTSTRAP, sans score — le modele muet sans une ligne d'erreur. Mesure le
# 2026-09-22, quand cette etape etait la derniere.
#
# Limite : un backend DEJA up n'est pas redemarre (idempotence). S'il a ete
# lance sans sidecar, il reste sans modele jusqu'a son prochain redemarrage.
c_head "3/7  Sidecar ML"
$DOCKER compose -f "$ROOT/apps/excubia-ml/docker-compose.yml" up -d >/dev/null 2>&1 \
  && c_ok "conteneur demarre" || c_skip "conteneur deja la (ou compose indisponible)"

# `GET /health` rend 503 TANT QUE le modele n'est pas charge — c'est ce qui
# rend l'attente utile : attendre le port dirait seulement que le processus
# existe, pas qu'il sait scorer.
for _ in $(seq 1 30); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:8001/health)" = "200" ] && break
  sleep 1
done
if [ "$(curl -s -o /dev/null -w '%{http_code}' http://localhost:8001/health)" = "200" ]; then
  c_ok "modele charge : $(curl -s http://localhost:8001/v1/meta | python3 -c 'import json,sys; m=json.load(sys.stdin); print(m["model_version"], "seuil", m["threshold"])')"
else
  # On continue : le backend tolere l'absence du sidecar (echec ferme), la
  # regle a seuils reste demontrable. Mais le modele, lui, ne parlera pas.
  c_fail "sidecar ML muet sur :8001 — le backend demarrera SANS modele ; le redemarrer une fois :8001 up"
fi

# ---- 4. backend ------------------------------------------------------------
c_head "4/7  Backend NestJS"
start_bg "backend" 3001 "$ROOT/apps/excubia-server" "$LOG_DIR/excubia-backend.log" npm run start:dev

# On sonde LE BROKER, pas le journal du backend. Quand le backend tournait
# deja, son journal appartient a un lancement precedent : le lire donnait un
# « MQTT pas encore connecte » alors que la connexion etait etablie — une
# alarme fausse dans le dernier endroit ou on veut en voir une, juste avant
# une demonstration.
MQTT_TARGET=$(grep -oP 'MQTT_BROKER_URL=\K\S+' .env 2>/dev/null || echo 'mqtt://localhost:1883')
if $DOCKER exec excubia-mosquitto mosquitto_pub -h localhost -t 'excubia/_probe' -m 'demo-up' >/dev/null 2>&1; then
  c_ok "broker MQTT joignable ($MQTT_TARGET)"
else
  c_fail "broker MQTT injoignable ($MQTT_TARGET) — aucun defaut ne remontera"
fi

# ---- 5. dashboard ----------------------------------------------------------
c_head "5/7  Tableau de bord Angular"
start_bg "dashboard" 4201 "$ROOT/apps/excubia-dashboard-ng" "$LOG_DIR/excubia-dashboard.log" npm start

# ---- 6. simulateur ---------------------------------------------------------
c_head "6/7  Simulateur de boitiers Jetson"
cd "$ROOT/apps/jetson-simulator/api"
npx prisma migrate deploy >/dev/null 2>&1 && c_ok "base du simulateur a jour"
start_bg "sim-api" 3100 "$ROOT/apps/jetson-simulator/api" "$LOG_DIR/excubia-sim-api.log" npm run start:dev
start_bg "sim-web" 4200 "$ROOT/apps/jetson-simulator/web" "$LOG_DIR/excubia-sim-web.log" npm start

# ---- 7. cablage simulateur -> machine seedee -------------------------------
#
# Sans cette etape la demo ne marche pas, et l'echec est silencieux : le
# simulateur publie, le broker transporte, le backend ignore. Le lien entre
# un boitier simule et une machine Excubia est le MATRICULE — c'est ce que
# porte le topic `excubia/machines/{matricule}/current`. Un boitier simule
# dont le matricule ne correspond a aucune machine emet dans le vide.
#
# Idempotent : on ne cree que si aucun boitier ne porte deja ce matricule.
c_head "7/7  Cablage du simulateur sur les machines de demo"

# Le lien entre un boitier simule et une machine Excubia est le MATRICULE :
# c'est lui qui voyage dans `excubia/machines/{matricule}/current`. Un boitier
# dont le matricule ne correspond a aucune machine publie dans le vide, sans
# erreur nulle part.
#
# DEUX machines, et c'est le coeur de la demonstration :
#   walid-01  n'a PAS de baseline ML  -> seule la regle a 9 A parle
#   MA-SK-02  EN a une (3,2125 / 1,4125, 12 954 fenetres) -> le MODELE parle aussi
# `ml-baseline.service.ts` est explicite : pas de baseline, pas de score, et
# jamais d'emprunt a une autre machine.
wire_machine() { # <matricule> <label> <baseMin> <baseMax>
  # STDOUT = "<jetsonId> <sensorId>", et RIEN d'autre : l'appelant le
  # capture avec $(...). Tout message d'etat part sur stderr.
  local matricule=$1 label=$2 bmin=$3 bmax=$4 jid sid
  jid=$(curl -s http://localhost:3100/jetsons | python3 -c "
import json,sys
try: rows = json.load(sys.stdin)
except Exception: rows = []
print(next((j['id'] for j in rows if j.get('matricule') == '$matricule'), ''))
" 2>/dev/null || echo "")

  if [ -z "$jid" ]; then
    jid=$(curl -s -X POST http://localhost:3100/jetsons -H 'Content-Type: application/json' \
      -d "{\"label\":\"$label\",\"matricule\":\"$matricule\",\"mqttHost\":\"localhost\",\"mqttPort\":1883,\"heartbeatIntervalMs\":5000}" \
      | python3 -c "import json,sys; print(json.load(sys.stdin)['id'])")
    c_ok "$label — boitier cree ($jid)" >&2   # stderr : stdout porte les ids
  else
    c_skip "$label — boitier deja present ($jid)" >&2
  fi

  # Un capteur `current`, et un seul : le modele livre est un modele CURRENT.
  sid=$(curl -s "http://localhost:3100/jetsons/$jid" | python3 -c "
import json,sys
d = json.load(sys.stdin)
print(next((x['id'] for x in d.get('sensors',[]) if x.get('type')=='current'), ''))
" 2>/dev/null || echo "")
  if [ -z "$sid" ]; then
    curl -s -X POST "http://localhost:3100/jetsons/$jid/sensors" -H 'Content-Type: application/json' \
      -d "{\"type\":\"current\",\"unit\":\"A\",\"publishIntervalMs\":2000,\"baselineMin\":$bmin,\"baselineMax\":$bmax,\"noise\":0.15,\"phi\":0.9,\"anomalyMode\":\"target\",\"anomalyFactor\":3,\"enabled\":true}" >/dev/null
    sid=$(curl -s "http://localhost:3100/jetsons/$jid" | python3 -c "
import json,sys
d = json.load(sys.stdin)
print(next((x['id'] for x in d.get('sensors',[]) if x.get('type')=='current'), ''))")
  fi
  # `target` VISE une valeur, il ne multiplie pas la baseline : 12,5 A est
  # 12,5 A. Bien au-dessus du seuil produit de 9 A, et a ~6,6 ecarts-types de
  # la baseline de MA-SK-02 — donc visible par les DEUX detecteurs.
  curl -s -X PUT "http://localhost:3100/jetsons/$jid/sensors/$sid" -H 'Content-Type: application/json' \
    -d '{"faultValue":12.5,"faultAfterSec":5,"faultDurationSec":60}' >/dev/null
  curl -s -X POST "http://localhost:3100/jetsons/$jid/start" >/dev/null
  echo "$jid $sid"
}

read -r WALID_JETSON WALID_SENSOR <<<"$(wire_machine \
  "2ea5a4dd-5c72-4955-a7c5-90307fdb02f8" "walid-01 (demo)" 2.8 3.6)"
c_ok "walid-01 — telemetrie en cours (seuil 9 A seulement, pas de baseline ML)"

# Baseline de MA-SK-02 : mean 3,2125 / std 1,4125. La bande du simulateur doit
# l'encadrer, sinon `deviation` part en fleche et TOUT alerte des le depart.
read -r MASK_JETSON MASK_SENSOR <<<"$(wire_machine \
  "fdd47b82-62b9-4c42-8733-a06b10c025a0" "MA-SK-02 (demo ML)" 2.9 3.5)"
c_ok "MA-SK-02 — telemetrie en cours (seuil 9 A ET modele)"

# ---- 7bis. mobile ----------------------------------------------------------
if [ "$WITH_MOBILE" = "1" ]; then
  c_head "Application mobile (Expo web)"
  # `config.ts` retombe sur http://localhost:3001 — juste pour la cible web,
  # faux pour un telephone sur le LAN, qui a besoin de l'IP de cette machine.
  if [ ! -f "$ROOT/apps/excubia-mobile/.env" ]; then
    if [ -f "$ROOT/apps/excubia-mobile/.env.example" ]; then
      cp "$ROOT/apps/excubia-mobile/.env.example" "$ROOT/apps/excubia-mobile/.env"
      c_ok ".env cree depuis .env.example"
    else
      printf 'EXPO_PUBLIC_API_URL=http://localhost:3001\n' > "$ROOT/apps/excubia-mobile/.env"
      c_ok ".env cree (EXPO_PUBLIC_API_URL=http://localhost:3001)"
    fi
  else
    c_skip ".env deja present"
  fi
  start_bg "mobile" 8081 "$ROOT/apps/excubia-mobile" "$LOG_DIR/excubia-mobile.log" \
    npx expo start --web --port 8081 || c_fail "mobile non demarre — voir $LOG_DIR/excubia-mobile.log"
else
  c_head "Application mobile"
  c_skip "ignoree (--no-mobile)"
fi

# ---- resume ----------------------------------------------------------------
# MA-SK-02 n'est pas creee par le seed et vit dans une AUTRE societe que les
# comptes de demo : sans le dire ici, l'ordre du modele « n'apparait pas » dans
# le tableau de bord d'admin@excubia.local. Lu en base, pas ecrit en dur.
MASK_COMPANY=$($DOCKER exec excubia-postgres psql -U excubia -d excubia -tAc \
  "SELECT c.name FROM \"Machine\" m JOIN \"Company\" c ON c.id = m.\"companyId\" WHERE m.name = 'MA-SK-02' LIMIT 1" \
  2>/dev/null || true)
if [ -z "$MASK_COMPANY" ]; then
  MASK_NOTE="MA-SK-02 est ABSENTE de cette base (le seed ne la cree pas) :
  son boitier publie dans le vide, le scenario ML n'est pas jouable."
else
  MASK_NOTE="MA-SK-02 appartient a « $MASK_COMPANY », pas a la societe des comptes
  de demo : admin@excubia.local ne voit pas ses ordres. Les montrer avec
  super-admin@excubia.local + selecteur de societe."
fi

cat <<EOF

────────────────────────────────────────────────────────────────
  PRET
────────────────────────────────────────────────────────────────
  Tableau de bord   http://localhost:4201
  API backend       http://localhost:3001
  Mobile (web)      http://localhost:8081
  Simulateur (UI)   http://localhost:4200
  Simulateur (API)  http://localhost:3100
  Sidecar ML        http://localhost:8001/v1/meta
  Console MinIO     http://localhost:9090
  MQTT              mqtt://localhost:1883

  Comptes crees par le seed — PAS ceux de l'ancien README :
    admin@excubia.local        / admin1234        (CLIENT_ADMIN)
    tech@excubia.local         / tech1234         (TECHNICIAN, assigne a walid-01)
    super-admin@excubia.local  / superadmin1234   (SUPER_ADMIN)

  Le moment de la demo — declencher un defaut de 12,5 A :

    walid-01  (regle a 9 A seulement, pas de baseline ML)
      curl -X POST http://localhost:3100/jetsons/$WALID_JETSON/sensors/$WALID_SENSOR/trigger

    MA-SK-02  (regle a 9 A ET modele — c'est celui a montrer)
      curl -X POST http://localhost:3100/jetsons/$MASK_JETSON/sensors/$MASK_SENSOR/trigger

  Ou dans l'interface : http://localhost:4200 → le boitier → capteur current
  → « Declencher maintenant ».

  Sur MA-SK-02, UN defaut produit DEUX ordres : la regle a seuils parle vers
  +20 s, le modele vers +60 s de plus — une fenetre de 60 s ne peut pas se
  fermer plus tot. Les deux episodes portent des cles distinctes (CURRENT et
  ML_CURRENT) pour qu'ils ne se masquent pas.

  L'ordre n'apparait que sur un FRONT MONTANT : un episode deja ouvert
  renvoie « ongoing » et ne cree rien. Si rien ne se passe, laisser le
  courant redescendre sous 9 A (~60 s) avant de redeclencher.

  Puis : l'ordre apparait dans le tableau de bord, et le technicien peut
  l'accepter et le resoudre depuis le mobile.

  $MASK_NOTE

  Logs :  tail -f $LOG_DIR/excubia-{backend,dashboard,sim-api,sim-web}.log
  Arret:  ./scripts/dev-down.sh  (puis kill \$(cat $LOG_DIR/excubia-*.log.pid))
────────────────────────────────────────────────────────────────
EOF
