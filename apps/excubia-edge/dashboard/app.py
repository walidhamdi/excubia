from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse
import json, os, socket, subprocess
import paho.mqtt.client as mqtt

app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
CONFIG_FILE = os.path.expanduser("~/excubia-edge/config.json")
def get_nav_menu(active="home"):
    """Menu de navigation commun à toutes les pages Jetson"""
    cfg = load_config()
    machine_name = cfg.get("name", "Non configuré")
    is_reg = cfg.get("registered", False)
    
    items = [
        ("home", "/", "🏠", "Accueil"),
        ("display", "/display", "🖥️", "Display"),
        ("config", "/config", "⚙️", "Configuration"),
        ("video", "/video", "📷", "Caméra"),
    ]
    
    nav_html = '<nav class="ex-nav">'
    nav_html += f'<div class="ex-nav-brand"><span>🛡️</span><div><div class="ex-nav-title">EXCUBIA</div><div class="ex-nav-sub">{machine_name}</div></div></div>'
    nav_html += '<div class="ex-nav-links">'
    for key, url, icon, label in items:
        cls = "active" if key == active else ""
        nav_html += f'<a href="{url}" class="ex-nav-link {cls}"><span>{icon}</span><span>{label}</span></a>'
    nav_html += '</div>'
    status_color = "#10b981" if is_reg else "#f59e0b"
    status_text = "REGISTERED" if is_reg else "NOT REGISTERED"
    nav_html += f'<div class="ex-nav-status"><span class="ex-dot" style="background:{status_color}"></span><span style="color:{status_color};font-size:11px;font-weight:600">{status_text}</span></div>'
    nav_html += '</nav>'
    
    nav_css = '''<style>
    .ex-nav { display: flex; align-items: center; justify-content: space-between; padding: 10px 20px; background: rgba(12,19,34,0.9); backdrop-filter: blur(12px); border-bottom: 1px solid rgba(0,229,255,0.15); position: sticky; top: 0; z-index: 1000; }
    .ex-nav-brand { display: flex; align-items: center; gap: 12px; font-family: system-ui, sans-serif; }
    .ex-nav-brand > span { font-size: 24px; }
    .ex-nav-title { color: #00e5ff; font-size: 18px; font-weight: 800; letter-spacing: 2px; }
    .ex-nav-sub { color: #4a5e80; font-size: 10px; letter-spacing: 1px; }
    .ex-nav-links { display: flex; gap: 6px; font-family: system-ui, sans-serif; }
    .ex-nav-link { display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; color: #64748b; text-decoration: none; border-radius: 8px; font-size: 13px; font-weight: 600; transition: all 0.2s; }
    .ex-nav-link:hover { color: #cbd5e1; background: rgba(0,229,255,0.05); }
    .ex-nav-link.active { background: rgba(0,229,255,0.15); color: #00e5ff; border: 1px solid rgba(0,229,255,0.3); }
    .ex-nav-status { display: flex; align-items: center; gap: 6px; padding: 4px 10px; background: rgba(0,0,0,0.3); border-radius: 20px; }
    .ex-dot { width: 8px; height: 8px; border-radius: 50%; }
    @keyframes ex-pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.5; } }
    .ex-dot { animation: ex-pulse 2s infinite; }
    </style>'''
    
    return nav_css + nav_html

def load_config():
    if os.path.exists(CONFIG_FILE):
        with open(CONFIG_FILE) as f:
            return json.load(f)
    return {"name": "", "zone": "", "line": "", "brand": "", "type": "", "server": "", "mqtt_port": 1883, "sensors": ["current", "vibration", "tower", "vision"], "registered": False, "machine_id": ""}

def save_config(cfg):
    with open(CONFIG_FILE, "w") as f:
        json.dump(cfg, f, indent=2)

def get_local_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except:
        return "unknown"

def test_mqtt(host, port):
    try:
        client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2)
        client.connect(host, int(port), keepalive=5)
        client.disconnect()
        return True
    except:
        return False

@app.get("/", response_class=HTMLResponse)
async def home():
    cfg = load_config()
    ip = get_local_ip()
    mqtt_ok = test_mqtt("localhost", 1883)
    server_ok = False
    try:
        import requests
        r = requests.get(f"http://{cfg.get('server', 'localhost')}:3001/machines", timeout=2)
        server_ok = r.status_code == 200
    except:
        pass
    
    nav = get_nav_menu("home")
    
    html = f"""<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Excubia Jetson — Accueil</title>
<style>
  * {{ margin: 0; padding: 0; box-sizing: border-box; }}
  html, body {{ width: 100%; min-height: 100vh; background: linear-gradient(135deg, #050a12 0%, #0a1628 50%, #050a12 100%); color: #cbd5e1; font-family: system-ui, sans-serif; }}
  .container {{ max-width: 1200px; margin: 0 auto; padding: 30px 20px; }}
  .hero {{ text-align: center; padding: 40px 20px; margin-bottom: 30px; }}
  .hero h1 {{ font-size: 42px; color: #00e5ff; font-weight: 800; letter-spacing: 4px; margin-bottom: 8px; text-shadow: 0 0 30px rgba(0,229,255,0.3); }}
  .hero p {{ color: #4a5e80; font-size: 14px; letter-spacing: 2px; }}
  .stats {{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin-bottom: 30px; }}
  @media (max-width:768px) {{ .stats {{ grid-template-columns: repeat(2, 1fr); }} }}
  .stat {{ background: rgba(12,19,34,0.6); backdrop-filter: blur(12px); border: 1px solid rgba(0,229,255,0.1); border-radius: 14px; padding: 20px; text-align: center; }}
  .stat-label {{ font-size: 10px; color: #4a5e80; letter-spacing: 2px; margin-bottom: 8px; }}
  .stat-value {{ font-size: 24px; font-weight: 800; color: #fff; }}
  .stat-value.ok {{ color: #10b981; }}
  .stat-value.err {{ color: #ef4444; }}
  .stat-value.warn {{ color: #f59e0b; }}
  .cards {{ display: grid; grid-template-columns: repeat(3, 1fr); gap: 20px; }}
  @media (max-width:768px) {{ .cards {{ grid-template-columns: 1fr; }} }}
  .card {{ background: rgba(12,19,34,0.6); backdrop-filter: blur(12px); border: 1px solid rgba(0,229,255,0.1); border-radius: 14px; padding: 24px; transition: all 0.3s; cursor: pointer; text-decoration: none; color: inherit; display: block; }}
  .card:hover {{ border-color: rgba(0,229,255,0.4); transform: translateY(-4px); box-shadow: 0 10px 30px rgba(0,229,255,0.1); }}
  .card-icon {{ font-size: 40px; margin-bottom: 12px; }}
  .card h3 {{ color: #fff; font-size: 16px; font-weight: 700; margin-bottom: 6px; }}
  .card p {{ color: #64748b; font-size: 12px; line-height: 1.5; }}
  .card-link {{ color: #00e5ff; font-size: 12px; font-weight: 600; margin-top: 12px; }}
  .footer {{ text-align: center; padding: 40px; color: #4a5e80; font-size: 11px; letter-spacing: 3px; }}
</style>
</head>
<body>
{nav}

<div class="container">
  <div class="hero">
    <h1>EXCUBIA</h1>
    <p>FACTORY AI SUPERVISOR — JETSON EDGE</p>
  </div>

  <div class="stats">
    <div class="stat">
      <div class="stat-label">IP JETSON</div>
      <div class="stat-value" style="font-size:16px">{ip}</div>
    </div>
    <div class="stat">
      <div class="stat-label">MQTT LOCAL</div>
      <div class="stat-value {'ok' if mqtt_ok else 'err'}">{'✓ OK' if mqtt_ok else '✗ OFF'}</div>
    </div>
    <div class="stat">
      <div class="stat-label">SERVEUR</div>
      <div class="stat-value {'ok' if server_ok else 'err'}">{'✓ OK' if server_ok else '✗ OFF'}</div>
    </div>
    <div class="stat">
      <div class="stat-label">MACHINE</div>
      <div class="stat-value {'ok' if cfg.get('registered') else 'warn'}" style="font-size:14px">{cfg.get('name', 'Non configurée')[:20]}</div>
    </div>
  </div>

  <div class="cards">
    <a href="/display" class="card">
      <div class="card-icon">🖥️</div>
      <h3>Display Mode</h3>
      <p>Écran plein écran pour atelier. 4 vues auto : normal, alerte panne, intervention, config.</p>
      <div class="card-link">Ouvrir le display →</div>
    </a>
    <a href="/config" class="card">
      <div class="card-icon">⚙️</div>
      <h3>Configuration</h3>
      <p>Configurer la machine, les capteurs, le serveur et tester la connexion.</p>
      <div class="card-link">Configurer →</div>
    </a>
    <a href="/video" class="card">
      <div class="card-icon">📷</div>
      <h3>Caméra Live</h3>
      <p>Voir le flux vidéo en direct de la webcam USB. Utile pour OCR écran HMI.</p>
      <div class="card-link">Voir la caméra →</div>
    </a>
  </div>

  <div class="footer">POWERED BY FIXTRONIX — INDUSTRIAL REPAIR SERVICES</div>
</div>
</body>
</html>"""
    return html

@app.get("/api/test")
async def test_connection(server: str, port: int = 1883):
    try:
        import requests
        r = requests.get(f"http://{server}:3001/machines", timeout=5)
        mqtt_ok = test_mqtt("localhost", 1883)
        return {"ok": True, "api": r.status_code == 200, "mqtt": mqtt_ok}
    except Exception as e:
        return {"ok": False, "error": str(e)}

@app.post("/api/register")
async def register(request: Request):
    data = await request.json()
    cfg = load_config()
    cfg.update(data)

    # Enregistrer sur le serveur NestJS
    try:
        import requests
        ip = get_local_ip()
        r = requests.post(f"http://{data['server']}:3001/machines/register", json={
            "name": data["name"],
            "type": data["type"],
            "brand": data["brand"],
            "zone": data["zone"],
            "line": data.get("line", ""),
            "jetsonIp": ip,
            "sensors": data["sensors"],
        }, timeout=10)

        result = r.json()
        cfg["machine_id"] = result.get("id", "")
        cfg["registered"] = True
        save_config(cfg)
        return {"ok": True, "machine_id": cfg["machine_id"]}
    except Exception as e:
        save_config(cfg)
        return {"ok": False, "error": str(e)}

@app.get("/api/status")
async def status():
    cfg = load_config()
    sensors = {}
    for s in cfg.get("sensors", []):
        sensors[f"{'⚡' if s=='current' else '📳' if s=='vibration' else '🚦' if s=='tower' else '📷' if s=='vision' else '🌡️' if s=='temperature' else '💪'} {s.upper()}"] = "En attente"
    return {"sensors": sensors, "registered": cfg.get("registered", False), "machine_id": cfg.get("machine_id", "")}

@app.post("/api/calibrate")
async def calibrate():
    return {"message": "Calibration sera disponible avec les capteurs physiques. Structure prête."}
@app.get("/api/cameras")
async def list_cameras():
    """Liste les cameras detectees avec leurs roles persistes"""
    import glob, subprocess, os
    cfg = load_config()
    camera_config = cfg.get("cameras", {})  # {device_num: {"role": "screen", "label": "..."}}

    # Slots par defaut
    slots = {
        "screen": {"id": "slot_screen", "type": "USB", "role": "screen", "label": "Ecran HMI", "status": "offline", "port": 8080, "device": None, "name": "", "icon": "📷", "description": "OCR code erreur"},
        "inside": {"id": "slot_inside", "type": "USB", "role": "inside", "label": "Interieur machine", "status": "offline", "port": 8080, "device": None, "name": "", "icon": "🔍", "description": "Cycle mecanique"},
        "thermal": {"id": "slot_thermal", "type": "USB", "role": "thermal", "label": "Thermique", "status": "offline", "port": 8080, "device": None, "name": "", "icon": "🔥", "description": "Point chaud"},
        "global": {"id": "slot_global", "type": "USB", "role": "global", "label": "Vue globale", "status": "offline", "port": 8080, "device": None, "name": "", "icon": "🌐", "description": "Operateur / capot"},
    }

    # Detecter les cameras uniques
    seen_buses = set()
    detected = []
    video_devices = sorted(glob.glob("/dev/video*"))

    for dev in video_devices:
        dev_num = int(dev.replace("/dev/video", ""))
        try:
            result = subprocess.run(["v4l2-ctl", "--device", dev, "--list-formats"],
                                   capture_output=True, text=True, timeout=2)
            if "Video Capture" not in result.stdout:
                continue

            devpath = os.readlink(f"/sys/class/video4linux/video{dev_num}/device") if os.path.exists(f"/sys/class/video4linux/video{dev_num}/device") else str(dev_num)
            usb_bus = devpath.split("/")[-1] if "/" in devpath else devpath

            if usb_bus in seen_buses:
                continue
            seen_buses.add(usb_bus)

            info = subprocess.run(["v4l2-ctl", "--device", dev, "--info"],
                                 capture_output=True, text=True, timeout=2)
            name = "USB Webcam"
            for line in info.stdout.split("\n"):
                if "Card type" in line:
                    name = line.split(":", 1)[1].strip()
                    break

            detected.append({"device": dev_num, "name": name, "bus": usb_bus})
        except Exception:
            pass

    # Assigner selon la config sauvegardee
    assigned_devices = set()
    for cam in detected:
        dev_key = str(cam["device"])
        if dev_key in camera_config:
            role = camera_config[dev_key].get("role", "screen")
            if role in slots and slots[role]["device"] is None:
                slots[role]["device"] = cam["device"]
                slots[role]["status"] = "detected"
                slots[role]["name"] = cam["name"]
                slots[role]["label"] = camera_config[dev_key].get("label", slots[role]["label"])
                assigned_devices.add(cam["device"])

    # Assigner les cameras non configurees au premier slot libre
    for cam in detected:
        if cam["device"] in assigned_devices:
            continue
        for role in ["screen", "inside", "thermal", "global"]:
            if slots[role]["device"] is None:
                slots[role]["device"] = cam["device"]
                slots[role]["status"] = "detected"
                slots[role]["name"] = cam["name"]
                break

    # Liste complete avec devices non configures
    result_list = list(slots.values())

    # Ajouter les cameras detectees mais non assignees (si plus de 3)
    all_assigned = set()
    for s in result_list:
        if s["device"] is not None:
            all_assigned.add(s["device"])
    for cam in detected:
        if cam["device"] not in all_assigned:
            result_list.append({
                "id": f"unassigned_{cam['device']}",
                "type": "USB",
                "role": "unassigned",
                "label": f"Non assignee ({cam['name'][:20]})",
                "status": "detected",
                "port": 8080,
                "device": cam["device"],
                "name": cam["name"],
            })

    return {"cameras": result_list, "detected_count": len(detected)}


@app.post("/api/cameras/assign")
async def assign_camera(request: Request):
    """Assigner un device a un role"""
    data = await request.json()
    device = str(data.get("device"))
    role = data.get("role")
    label = data.get("label", "")

    cfg = load_config()
    if "cameras" not in cfg:
        cfg["cameras"] = {}

    # Retirer ce device d'un ancien role
    cfg["cameras"] = {k: v for k, v in cfg["cameras"].items() if k != device}

    if role and role != "none":
        cfg["cameras"][device] = {"role": role, "label": label}

    save_config(cfg)
    return {"ok": True}

@app.get("/video")
async def video_stream(device: int = 0):
    """Stream vidéo réel de la webcam USB"""
    from fastapi.responses import StreamingResponse
    import sys
    sys.path.insert(0, "/home/hamdi/excubia-edge/dashboard")
    from camera_stream import generate_mjpeg
    return StreamingResponse(generate_mjpeg(device), media_type="multipart/x-mixed-replace; boundary=frame")

@app.get("/video_OLD_SIMULATED")
async def video_stream_old():
    """Ancien stream simulé — gardé pour référence"""
    import io, time
    from fastapi.responses import StreamingResponse

    def generate():
        while True:
            # Générer une image de test SVG convertie en JPEG simulé
            timestamp = time.strftime("%H:%M:%S")
            svg = f"""<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480">
                <rect width="640" height="480" fill="#0c1322"/>
                <rect x="20" y="20" width="600" height="440" fill="none" stroke="#00e5ff" stroke-width="2" rx="10"/>
                <text x="320" y="200" text-anchor="middle" fill="#00e5ff" font-size="24" font-family="monospace">EXCUBIA CAM PREVIEW</text>
                <text x="320" y="240" text-anchor="middle" fill="#4a5e80" font-size="16" font-family="monospace">Caméra simulée — En attente hardware</text>
                <text x="320" y="280" text-anchor="middle" fill="#10b981" font-size="20" font-family="monospace">{timestamp}</text>
                <circle cx="580" cy="40" r="8" fill="#10b981"/>
                <text x="560" y="44" text-anchor="end" fill="#10b981" font-size="12" font-family="monospace">LIVE</text>
            </svg>"""
            # Envoyer comme image SVG dans un flux MJPEG-like
            yield (b"--frame\r\nContent-Type: image/svg+xml\r\n\r\n" + svg.encode() + b"\r\n")
            time.sleep(0.5)

    return StreamingResponse(generate(), media_type="multipart/x-mixed-replace; boundary=frame")



@app.get("/display", response_class=HTMLResponse)
async def display():
    import json, os
    CONFIG_FILE = os.path.expanduser("~/excubia-edge/config.json")
    cfg = {}
    if os.path.exists(CONFIG_FILE):
        with open(CONFIG_FILE) as f:
            cfg = json.load(f)
    html_path = os.path.expanduser("~/excubia-edge/dashboard/display.html")
    with open(html_path) as f:
        html = f.read()
    html = html.replace("__SERVER_IP__", cfg.get("server", "localhost"))
    html = html.replace("__MACHINE_ID__", cfg.get("machine_id", ""))
    return html




@app.get("/config", response_class=HTMLResponse)
async def config_page():
    html_path = os.path.expanduser("~/excubia-edge/dashboard/config.html")
    with open(html_path) as f:
        html = f.read()
    nav = get_nav_menu("config")
    # Injecter le menu juste après <body>
    html = html.replace("<body>", "<body>\n" + nav)
    return html

@app.get("/api/config")
async def api_get_config():
    cfg = load_config()
    cfg["jetsonIp"] = get_local_ip()
    return cfg

@app.post("/api/config")
async def api_save_config(request: Request):
    data = await request.json()
    cfg = load_config()
    cfg.update(data)
    save_config(cfg)
    return {"ok": True}

@app.get("/api/scan/hardware")
async def api_scan_hardware():
    """Scan I2C, UART, 1-Wire pour détecter les capteurs"""
    import subprocess, glob
    current = []
    vibration = []
    temperature = []

    # Scan I2C
    try:
        result = subprocess.run(["i2cdetect", "-y", "-r", "1"], capture_output=True, text=True, timeout=5)
        output = result.stdout
        # Parser les adresses trouvées
        for line in output.split("\n")[1:]:
            parts = line.split(":")
            if len(parts) == 2:
                for addr in parts[1].split():
                    if addr != "--" and addr != "":
                        addr_hex = "0x" + addr
                        if addr in ["48", "49", "4a", "4b"]:
                            current.append({"name": f"ADS1115 @ {addr_hex}", "detail": "Module 4 canaux ADC", "value": "detected", "unit": ""})
                        elif addr in ["53", "1d"]:
                            vibration.append({"name": f"ADXL345 @ {addr_hex}", "detail": "Accelerometer 3-axis ±16g", "value": "detected", "unit": ""})
                        elif addr == "33":
                            temperature.append({"name": f"MLX90640 @ {addr_hex}", "detail": "Thermal camera 32x24", "value": "detected", "unit": "°C"})
    except Exception as e:
        print(f"I2C scan error: {e}")

    # Scan 1-Wire (DS18B20)
    try:
        ds_devices = glob.glob("/sys/bus/w1/devices/28-*")
        for dev in ds_devices:
            addr = dev.split("/")[-1]
            temperature.append({"name": f"DS18B20 {addr[:12]}", "detail": "1-Wire temperature sensor", "value": "detected", "unit": "°C"})
    except:
        pass

    # Scan UART (PZEM)
    try:
        if os.path.exists("/dev/ttyTHS1") or os.path.exists("/dev/ttyUSB0"):
            current.append({"name": "UART port available", "detail": "PZEM-004T Modbus (à tester)", "value": "port OK", "unit": ""})
    except:
        pass

    total = len(current) + len(vibration) + len(temperature)
    return {"current": current, "vibration": vibration, "temperature": temperature, "total": total}

@app.get("/api/network")
async def api_network():
    cfg = load_config()
    ip = get_local_ip()
    mqtt_ok = test_mqtt("localhost", 1883)
    server_ok = False
    try:
        import requests
        r = requests.get(f"http://{cfg.get('server', 'localhost')}:3001/machines", timeout=2)
        server_ok = r.status_code == 200
    except:
        pass
    return {
        "ethernetIp": ip,
        "serverUrl": f"http://{cfg.get('server', '—')}:3001",
        "mqttOk": mqtt_ok,
        "serverOk": server_ok,
    }

@app.get("/api/system")
async def api_system():
    import subprocess, time
    stats = {"cpu": 0, "ram": 0, "temp": 0, "uptime": "—", "msgCount": 0, "ticketCount": 0}
    try:
        with open("/proc/loadavg") as f:
            stats["cpu"] = float(f.read().split()[0]) * 25
        with open("/proc/meminfo") as f:
            lines = f.readlines()
            total = int(lines[0].split()[1])
            available = int(lines[2].split()[1])
            stats["ram"] = round(((total - available) / total) * 100)
        try:
            with open("/sys/class/thermal/thermal_zone0/temp") as f:
                stats["temp"] = int(f.read()) / 1000
        except:
            pass
        with open("/proc/uptime") as f:
            uptime_sec = float(f.read().split()[0])
            days = int(uptime_sec // 86400)
            hours = int((uptime_sec % 86400) // 3600)
            stats["uptime"] = f"{days}j {hours}h"
    except Exception as e:
        print(f"System stats error: {e}")
    return stats

@app.post("/api/restart")
async def api_restart():
    return {"ok": True, "message": "Restart planifié"}

@app.post("/api/reset")
async def api_reset():
    cfg_default = {"name": "", "zone": "", "line": "", "brand": "", "type": "", "server": "", "mqtt_port": 1883, "sensors": ["current", "vibration", "tower", "vision"], "registered": False, "machine_id": ""}
    save_config(cfg_default)
    return {"ok": True}

# ============================================
# OCR SCREEN - Service en arriere-plan
# ============================================
import threading

_ocr_thread = None
_ocr_running = False

def ocr_worker():
    """Worker OCR qui tourne dans un thread"""
    global _ocr_running
    import time, re, json
    try:
        import pytesseract
        import cv2
        from camera_stream import get_camera
    except Exception as e:
        print(f"[OCR] Import error: {e}")
        return

    import paho.mqtt.client as mqtt_lib

    ERROR_PATTERNS = [
        r'(?i)err(?:or|eur)?\s*[#:]?\s*(\d{3,5})',
        r'(?i)code\s*[#:]?\s*(\d{3,5})',
        r'(?i)alarm\s*[#:]?\s*(\d{3,5})',
        r'(?i)fault\s*[#:]?\s*(\d{3,5})',
        r'#(\d{3,5})',
        r'E(\d{3,5})',
    ]

    def preprocess(frame):
        # Preprocessing simple : gray scale seulement (comme le debug qui marche)
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        return gray

    cfg = load_config()
    device = None
    for dev_num, info in cfg.get("cameras", {}).items():
        if info.get("role") == "screen":
            device = int(dev_num)
            break

    if device is None:
        print("[OCR] Aucune camera 'screen' configuree. Arret du worker.")
        return

    print(f"[OCR] Demarrage sur /dev/video{device}")
    cam = get_camera(device)
    time.sleep(3)

    client = mqtt_lib.Client(mqtt_lib.CallbackAPIVersion.VERSION2)
    try:
        client.connect("localhost", 1883)
        client.loop_start()
    except Exception as e:
        print(f"[OCR] MQTT error: {e}")
        return

    machine_name = cfg.get("name", "Machine")
    last_code = None
    last_publish = 0

    last_frame_hash = None
    
    while _ocr_running:
        try:
            with cam.lock:
                if cam.frame is None:
                    frame = None
                else:
                    frame = cam.frame.copy()

            if frame is None:
                time.sleep(2)
                continue

            # Skip si la frame n'a pas change significativement
            small = cv2.resize(frame, (80, 45))
            gray_small = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
            h = hash(gray_small.tobytes())
            if h == last_frame_hash:
                time.sleep(0.5)
                continue
            last_frame_hash = h

            processed = preprocess(frame)
            text = pytesseract.image_to_string(processed, lang='eng').strip()

            if text:
                for pattern in ERROR_PATTERNS:
                    match = re.search(pattern, text)
                    if match:
                        code = match.group(1)
                        if code != last_code or (time.time() - last_publish) > 60:
                            print(f"[OCR] Code detecte: #{code}")
                            # Nettoyer le texte : ne garder que les lignes "propres" (texte lisible)
                            clean_lines = []
                            for line in text.split('\n'):
                                line = line.strip()
                                # Garder seulement les lignes avec assez de caracteres alphanumeriques
                                alnum_count = sum(c.isalnum() or c.isspace() or c in '#:.,-' for c in line)
                                if len(line) >= 3 and alnum_count / max(len(line), 1) > 0.7:
                                    clean_lines.append(line)
                            clean_text = ' | '.join(clean_lines[:3])[:150]
                            
                            payload = {
                                "errorCode": code,
                                "error_code": code,
                                "error_text": f"ERROR #{code}",
                                "error_description": clean_text,
                                "source": "ocr_screen",
                                "priority": 70,
                                "state": "ERROR"
                            }
                            client.publish(f"excubia/machines/{machine_name}/vision", json.dumps(payload))
                            last_code = code
                            last_publish = time.time()
                        break
            time.sleep(1)
        except Exception as e:
            print(f"[OCR] Erreur: {e}")
            time.sleep(3)

    client.loop_stop()
    client.disconnect()
    print("[OCR] Arret")


def start_ocr():
    global _ocr_thread, _ocr_running
    if _ocr_running:
        return
    _ocr_running = True
    _ocr_thread = threading.Thread(target=ocr_worker, daemon=True)
    _ocr_thread.start()


@app.post("/api/ocr/start")
async def api_ocr_start():
    start_ocr()
    return {"ok": True, "status": "started"}


@app.post("/api/ocr/stop")
async def api_ocr_stop():
    global _ocr_running
    _ocr_running = False
    return {"ok": True, "status": "stopped"}


@app.get("/api/ocr/status")
async def api_ocr_status():
    global _ocr_running
    return {"running": _ocr_running}


# ============================================
# OCR SCREEN - Service en arriere-plan
# ============================================
import threading

_ocr_thread = None
_ocr_running = False

def ocr_worker():
    """Worker OCR qui tourne dans un thread"""
    global _ocr_running
    import time, re, json
    try:
        import pytesseract
        import cv2
        from camera_stream import get_camera
    except Exception as e:
        print(f"[OCR] Import error: {e}")
        return

    import paho.mqtt.client as mqtt_lib

    ERROR_PATTERNS = [
        r'(?i)err(?:or|eur)?\s*[#:]?\s*(\d{3,5})',
        r'(?i)code\s*[#:]?\s*(\d{3,5})',
        r'(?i)alarm\s*[#:]?\s*(\d{3,5})',
        r'(?i)fault\s*[#:]?\s*(\d{3,5})',
        r'#(\d{3,5})',
        r'E(\d{3,5})',
    ]

    def preprocess(frame):
        # Preprocessing simple : gray scale seulement (comme le debug qui marche)
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        return gray

    cfg = load_config()
    device = None
    for dev_num, info in cfg.get("cameras", {}).items():
        if info.get("role") == "screen":
            device = int(dev_num)
            break

    if device is None:
        print("[OCR] Aucune camera 'screen' configuree. Arret du worker.")
        return

    print(f"[OCR] Demarrage sur /dev/video{device}")
    cam = get_camera(device)
    time.sleep(3)

    client = mqtt_lib.Client(mqtt_lib.CallbackAPIVersion.VERSION2)
    try:
        client.connect("localhost", 1883)
        client.loop_start()
    except Exception as e:
        print(f"[OCR] MQTT error: {e}")
        return

    machine_name = cfg.get("name", "Machine")
    last_code = None
    last_publish = 0

    last_frame_hash = None
    
    while _ocr_running:
        try:
            with cam.lock:
                if cam.frame is None:
                    frame = None
                else:
                    frame = cam.frame.copy()

            if frame is None:
                time.sleep(2)
                continue

            # Skip si la frame n'a pas change significativement
            small = cv2.resize(frame, (80, 45))
            gray_small = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
            h = hash(gray_small.tobytes())
            if h == last_frame_hash:
                time.sleep(0.5)
                continue
            last_frame_hash = h

            processed = preprocess(frame)
            text = pytesseract.image_to_string(processed, lang='eng').strip()

            if text:
                for pattern in ERROR_PATTERNS:
                    match = re.search(pattern, text)
                    if match:
                        code = match.group(1)
                        if code != last_code or (time.time() - last_publish) > 60:
                            print(f"[OCR] Code detecte: #{code}")
                            # Nettoyer le texte : ne garder que les lignes "propres" (texte lisible)
                            clean_lines = []
                            for line in text.split('\n'):
                                line = line.strip()
                                # Garder seulement les lignes avec assez de caracteres alphanumeriques
                                alnum_count = sum(c.isalnum() or c.isspace() or c in '#:.,-' for c in line)
                                if len(line) >= 3 and alnum_count / max(len(line), 1) > 0.7:
                                    clean_lines.append(line)
                            clean_text = ' | '.join(clean_lines[:3])[:150]
                            
                            payload = {
                                "errorCode": code,
                                "error_code": code,
                                "error_text": f"ERROR #{code}",
                                "error_description": clean_text,
                                "source": "ocr_screen",
                                "priority": 70,
                                "state": "ERROR"
                            }
                            client.publish(f"excubia/machines/{machine_name}/vision", json.dumps(payload))
                            last_code = code
                            last_publish = time.time()
                        break
            time.sleep(1)
        except Exception as e:
            print(f"[OCR] Erreur: {e}")
            time.sleep(3)

    client.loop_stop()
    client.disconnect()
    print("[OCR] Arret")


def start_ocr():
    global _ocr_thread, _ocr_running
    if _ocr_running:
        return
    _ocr_running = True
    _ocr_thread = threading.Thread(target=ocr_worker, daemon=True)
    _ocr_thread.start()


@app.post("/api/ocr/start")
async def api_ocr_start():
    start_ocr()
    return {"ok": True, "status": "started"}


@app.post("/api/ocr/stop")
async def api_ocr_stop():
    global _ocr_running
    _ocr_running = False
    return {"ok": True, "status": "stopped"}


@app.get("/api/ocr/status")
async def api_ocr_status():
    global _ocr_running
    return {"running": _ocr_running}


# ============================================
# HEARTBEAT WORKER - signal de vie toutes les 30s
# ============================================
_heartbeat_running = False

def heartbeat_worker():
    """Publie un heartbeat MQTT toutes les 30s"""
    global _heartbeat_running
    import time, json, os
    import paho.mqtt.client as mqtt_lib
    
    cfg = load_config()
    machine_id = cfg.get("machine_id", "")
    machine_name = cfg.get("name", "")
    
    if not machine_id:
        print("[HEARTBEAT] Aucun machine_id configuré, arrêt")
        return
    
    client = mqtt_lib.Client(mqtt_lib.CallbackAPIVersion.VERSION2)
    try:
        client.connect("localhost", 1883)
        client.loop_start()
        print(f"[HEARTBEAT] Connecté au broker MQTT, machine={machine_name}")
    except Exception as e:
        print(f"[HEARTBEAT] MQTT connexion échouée : {e}")
        return
    
    _heartbeat_running = True
    boot_time = time.time()
    
    while _heartbeat_running:
        try:
            # Récupérer infos système
            uptime = int(time.time() - boot_time)
            
            # CPU temp (Jetson)
            cpu_temp = None
            try:
                with open('/sys/class/thermal/thermal_zone0/temp') as f:
                    cpu_temp = int(f.read().strip()) / 1000.0
            except:
                pass
            
            # CPU usage
            cpu_pct = None
            try:
                import psutil
                cpu_pct = psutil.cpu_percent(interval=0.5)
            except:
                pass
            
            # Mémoire
            mem_pct = None
            try:
                import psutil
                mem_pct = psutil.virtual_memory().percent
            except:
                pass
            
            # État caméras
            cfg_live = load_config()
            cameras_configured = len(cfg_live.get("cameras", {}))
            
            # État OCR
            ocr_active = _ocr_running if '_ocr_running' in globals() else False
            
            payload = {
                "machine_id": machine_id,
                "machine_name": machine_name,
                "timestamp": time.time(),
                "uptime_seconds": uptime,
                "cpu_temp_c": cpu_temp,
                "cpu_percent": cpu_pct,
                "memory_percent": mem_pct,
                "cameras_configured": cameras_configured,
                "ocr_active": ocr_active,
                "status": "online"
            }
            
            topic = f"excubia/jetsons/{machine_id}/heartbeat"
            client.publish(topic, json.dumps(payload))
            
        except Exception as e:
            print(f"[HEARTBEAT] Erreur : {e}")
        
        time.sleep(30)
    
    print("[HEARTBEAT] Arrêt du worker")
    client.loop_stop()
    client.disconnect()


def start_heartbeat():
    """Démarre le heartbeat dans un thread"""
    global _heartbeat_running
    if _heartbeat_running:
        print("[HEARTBEAT] Déjà actif")
        return
    import threading
    t = threading.Thread(target=heartbeat_worker, daemon=True)
    t.start()


@app.on_event("startup")
async def startup_event():
    """Demarrer l'OCR et le heartbeat automatiquement"""
    import time
    time.sleep(2)
    
    # Démarrer le heartbeat
    print("[HEARTBEAT] Demarrage automatique")
    start_heartbeat()
    
    # Démarrer l'OCR si camera screen configurée
    cfg = load_config()
    for dev_num, info in cfg.get("cameras", {}).items():
        if info.get("role") == "screen":
            print("[OCR] Auto-demarrage detecte")
            start_ocr()
            break
@app.get("/api/ocr/debug")
async def ocr_debug():
    """Debug: capture la frame actuelle et fait l'OCR"""
    import cv2, pytesseract, re, base64
    try:
        from camera_stream import get_camera
    except Exception as e:
        return {"error": str(e)}
    
    cfg = load_config()
    device = None
    for dev_num, info in cfg.get("cameras", {}).items():
        if info.get("role") == "screen":
            device = int(dev_num)
            break
    
    if device is None:
        return {"error": "Aucune camera 'screen' configuree"}
    
    cam = get_camera(device)
    
    with cam.lock:
        if cam.frame is None:
            return {"error": "Pas de frame disponible"}
        frame = cam.frame.copy()
    
    # OCR direct
    gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
    text_raw = pytesseract.image_to_string(gray, lang='eng').strip()
    
    # OCR avec preprocessing
    clahe = cv2.createCLAHE(clipLimit=3.0, tileGridSize=(8, 8))
    enhanced = clahe.apply(gray)
    binary = cv2.adaptiveThreshold(enhanced, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 11, 2)
    text_processed = pytesseract.image_to_string(binary, lang='eng').strip()
    
    # Chercher les codes
    patterns = [
        r'(?i)err(?:or|eur)?\s*[#:]?\s*(\d{3,5})',
        r'#(\d{3,5})',
        r'(\d{4,5})',
    ]
    codes = []
    for p in patterns:
        codes.extend(re.findall(p, text_raw + ' ' + text_processed))
    
    # Encoder la frame en base64 pour affichage
    ret, jpeg = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 60])
    frame_b64 = base64.b64encode(jpeg.tobytes()).decode() if ret else ""
    
    return {
        "device": device,
        "frame_size": f"{frame.shape[1]}x{frame.shape[0]}",
        "text_raw": text_raw,
        "text_processed": text_processed,
        "codes_found": list(set(codes)),
        "frame_b64": f"data:image/jpeg;base64,{frame_b64}"
    }
if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8080)




