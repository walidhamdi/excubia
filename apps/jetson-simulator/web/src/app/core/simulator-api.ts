import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

export interface VirtualSensor {
  id: string;
  jetsonId: string;
  type: string;
  unit: string | null;
  publishIntervalMs: number;
  baselineMin: number;
  baselineMax: number;
  noise: number;
  /** Coefficient de memoire AR(1). 0.9 par defaut. */
  phi: number;
  anomalyMode: FaultType;
  anomalyFactor: number;
  /** Valeur émise en mode `target`. */
  faultValue: number | null;

  // ---- Planification de la panne ----
  faultArmedAt: string | null;
  faultAfterSec: number;
  faultDurationSec: number | null;
  faultRepeatSec: number | null;
  /** DÉRIVÉ par le serveur — jamais envoyé en écriture. */
  fault?: FaultState;

  enabled: boolean;
}

/** Nature de la panne injectée. */
export type FaultType = 'none' | 'spike' | 'drift' | 'dropout' | 'target';

/**
 * Phase courante, calculée côté serveur à chaque lecture.
 *
 * Le compte à rebours vient donc de l'horloge du serveur : le navigateur ne
 * décompte rien lui-même, il affiche ce qu'on lui dit. Deux horloges qui
 * dérivent afficheraient sinon deux vérités.
 */
export interface FaultState {
  phase: 'healthy' | 'pending' | 'faulted';
  secondsLeft: number | null;
}

export interface VirtualJetson {
  id: string;
  label: string;
  /** null tant que le boîtier ne s'est pas enrôlé — Excubia l'attribue. */
  matricule: string | null;
  mqttHost: string;
  mqttPort: number;
  apiUrl: string;
  enrollmentSecret: string;
  /** Jeton de société Excubia : enrôlement automatique dans cette société. */
  companyToken: string | null;
  heartbeatIntervalMs: number;
  status: string;
  /** Réponse d'Excubia au dernier enrôlement (null si arrêté). */
  enrollStatus: 'DETECTED' | 'UNALLOCATED' | 'AVAILABLE' | 'BOUND' | null;
  /** Code à saisir côté Excubia, tant que le boîtier n'était que détecté. */
  pairingCode: string | null;
  lastError: string | null;
  lastStartedAt: string | null;
  running: boolean;
  sensors: VirtualSensor[];
}

export interface LogLine {
  at: string;
  jetsonId: string;
  level: 'info' | 'warn' | 'error';
  message: string;
}

/**
 * Bande de seuil + indicateur non-technique, servis par l'API du simulateur
 * (`GET /contract/thresholds`). Le web ne code AUCUN seuil en dur : il lit la
 * source unique du simulateur (elle-même synchronisée avec Excubia).
 */
export interface Band {
  level: 'safe' | 'intermediate' | 'trigger';
  color: 'green' | 'amber' | 'red';
  range: string;
  label: string;
  ticket: 'CRITICAL' | 'HIGH' | null;
}
export interface SensorSpec {
  emits: string;
  unit: string | null;
  bands: Band[];
  always?: Band;
  never?: boolean;
  alarmExample?: number;
  healthyExample?: number;
}
export interface ContractThresholds {
  thresholds: {
    current: { runningBelow: number; peakBelow: number };
    vibration: { warningAbove: number; anomalyAbove: number };
    tower: { greenMax: number; orangeMax: number };
  };
  sensors: Record<string, SensorSpec>;
}

const API = 'http://localhost:3100';

/**
 * Accès à l'API du simulateur.
 *
 * `jetsons` est un signal rechargé après chaque écriture : l'UI n'a jamais à
 * deviner l'état d'un boîtier, elle relit la source.
 */
@Injectable({ providedIn: 'root' })
export class SimulatorApi {
  private readonly http = inject(HttpClient);

  readonly jetsons = signal<VirtualJetson[]>([]);
  readonly logs = signal<LogLine[]>([]);

  async reload(): Promise<void> {
    this.jetsons.set(await firstValueFrom(this.http.get<VirtualJetson[]>(`${API}/jetsons`)));
  }

  async reloadLogs(): Promise<void> {
    this.logs.set(await firstValueFrom(this.http.get<LogLine[]>(`${API}/jetsons/logs`)));
  }

  defaults() {
    return firstValueFrom(this.http.get<{
      mqttHost: string; mqttPort: number; apiUrl: string; enrollmentSecret: string;
    }>(`${API}/jetsons/defaults`));
  }

  /** Seuils + bandes (indicateur non-technique + légende). Source unique. */
  contractThresholds() {
    return firstValueFrom(this.http.get<ContractThresholds>(`${API}/contract/thresholds`));
  }

  create(data: Partial<VirtualJetson>) {
    return firstValueFrom(this.http.post<VirtualJetson>(`${API}/jetsons`, data));
  }

  update(id: string, data: Partial<VirtualJetson>) {
    return firstValueFrom(this.http.put<VirtualJetson>(`${API}/jetsons/${id}`, data));
  }

  remove(id: string) {
    return firstValueFrom(this.http.delete(`${API}/jetsons/${id}`));
  }

  start(id: string) {
    return firstValueFrom(this.http.post(`${API}/jetsons/${id}/start`, {}));
  }

  stop(id: string) {
    return firstValueFrom(this.http.post(`${API}/jetsons/${id}/stop`, {}));
  }

  startAll() {
    return firstValueFrom(this.http.post(`${API}/jetsons/start-all`, {}));
  }

  stopAll() {
    return firstValueFrom(this.http.post(`${API}/jetsons/stop-all`, {}));
  }

  addSensor(jetsonId: string, data: Partial<VirtualSensor>) {
    return firstValueFrom(this.http.post<VirtualSensor>(`${API}/jetsons/${jetsonId}/sensors`, data));
  }

  updateSensor(jetsonId: string, id: string, data: Partial<VirtualSensor>) {
    return firstValueFrom(this.http.put<VirtualSensor>(`${API}/jetsons/${jetsonId}/sensors/${id}`, data));
  }

  removeSensor(jetsonId: string, id: string) {
    return firstValueFrom(this.http.delete(`${API}/jetsons/${jetsonId}/sensors/${id}`));
  }

  /** Démarre le compte à rebours avec le délai/durée enregistrés. */
  armFault(jetsonId: string, id: string) {
    return firstValueFrom(this.http.post<VirtualSensor>(`${API}/jetsons/${jetsonId}/sensors/${id}/arm`, {}));
  }

  /** Bascule en panne immédiatement (délai forcé à 0). */
  triggerFault(jetsonId: string, id: string) {
    return firstValueFrom(this.http.post<VirtualSensor>(`${API}/jetsons/${jetsonId}/sensors/${id}/trigger`, {}));
  }

  /** Désarme : retour à la baseline saine. */
  resetFault(jetsonId: string, id: string) {
    return firstValueFrom(this.http.post<VirtualSensor>(`${API}/jetsons/${jetsonId}/sensors/${id}/reset`, {}));
  }
}
