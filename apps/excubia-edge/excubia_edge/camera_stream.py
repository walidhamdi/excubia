"""
Camera Stream - Real webcam MJPEG stream with auto-reconnect
"""
import cv2
import time
from threading import Thread, Lock

from .logger import logger

class CameraStream:
    def __init__(self, device=0, width=1280, height=720, fps=30):
        self.device = device
        self.width = width
        self.height = height
        self.fps = fps
        self.cap = None
        self.frame = None
        self.lock = Lock()
        self.running = False
        self.last_frame_time = 0
        self.reconnect_attempts = 0

    def start(self):
        if self.running:
            return
        self.running = True
        Thread(target=self._update, daemon=True).start()
        logger.info("[CAM%s] Stream thread démarré", self.device)
        return True

    def _open_camera(self):
        if self.cap:
            try:
                self.cap.release()
            except:
                pass
            self.cap = None

        self.cap = cv2.VideoCapture(self.device)
        self.cap.set(cv2.CAP_PROP_FRAME_WIDTH, self.width)
        self.cap.set(cv2.CAP_PROP_FRAME_HEIGHT, self.height)
        self.cap.set(cv2.CAP_PROP_FPS, self.fps)
        self.cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*'MJPG'))

        if self.cap.isOpened():
            logger.info("[CAM%s] Connecté", self.device)
            self.reconnect_attempts = 0
            return True
        else:
            logger.warning("[CAM%s] Échec connexion (tentative %s)", self.device, self.reconnect_attempts)
            return False

    def _update(self):
        while self.running:
            if self.cap is None or not self.cap.isOpened():
                self._open_camera()
                if self.cap is None or not self.cap.isOpened():
                    self.reconnect_attempts += 1
                    with self.lock:
                        self.frame = None
                    time.sleep(2)
                    continue

            ret, frame = self.cap.read()
            if ret and frame is not None:
                with self.lock:
                    self.frame = frame
                    self.last_frame_time = time.time()
            else:
                # Caméra déconnectée ?
                if time.time() - self.last_frame_time > 3:
                    logger.warning("[CAM%s] Pas de frame depuis 3s, reconnexion...", self.device)
                    self.cap.release()
                    self.cap = None
                    with self.lock:
                        self.frame = None
                    time.sleep(1)

            time.sleep(1.0 / self.fps)

    def get_jpeg(self, quality=70):
        with self.lock:
            if self.frame is None:
                return None
            frame = self.frame.copy()

        # Overlay EXCUBIA
        timestamp = time.strftime("%H:%M:%S")
        cv2.rectangle(frame, (10, 10), (300, 60), (12, 19, 34), -1)
        cv2.putText(frame, "EXCUBIA LIVE", (20, 35), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0, 229, 255), 2)
        cv2.putText(frame, timestamp, (20, 55), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1)
        cv2.circle(frame, (frame.shape[1] - 30, 30), 8, (16, 185, 129), -1)
        cv2.putText(frame, "LIVE", (frame.shape[1] - 80, 35), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (16, 185, 129), 1)

        ret, jpeg = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, quality])
        if ret:
            return jpeg.tobytes()
        return None

    def stop(self):
        self.running = False
        if self.cap:
            self.cap.release()

# Instances par device
_cameras = {}
_cameras_lock = Lock()

def get_camera(device=0):
    with _cameras_lock:
        if device not in _cameras:
            _cameras[device] = CameraStream(device=device)
            _cameras[device].start()
        return _cameras[device]

def generate_mjpeg(device=0):
    cam = get_camera(device)
    while True:
        jpeg = cam.get_jpeg()
        if jpeg is None:
            # Placeholder "Caméra hors ligne"
            import numpy as np
            frame = np.zeros((480, 640, 3), dtype=np.uint8)
            frame[:] = (18, 25, 40)
            cv2.putText(frame, "CAMERA DISCONNECTED", (120, 220), cv2.FONT_HERSHEY_SIMPLEX, 0.8, (100, 116, 139), 2)
            cv2.putText(frame, "Waiting for reconnection...", (150, 260), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (74, 94, 128), 1)
            ret, jpeg_data = cv2.imencode('.jpg', frame, [cv2.IMWRITE_JPEG_QUALITY, 70])
            if ret:
                yield (b'--frame\r\nContent-Type: image/jpeg\r\n\r\n' + jpeg_data.tobytes() + b'\r\n')
            time.sleep(1)
            continue
        yield (b'--frame\r\n'
               b'Content-Type: image/jpeg\r\n\r\n' + jpeg + b'\r\n')
        time.sleep(1.0 / 30)