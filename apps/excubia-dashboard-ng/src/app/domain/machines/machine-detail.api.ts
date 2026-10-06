import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { tenantScoped, toParams } from '@core/http/http-context';
import type {
  AvailableJetsonDto,
  FaultRecordDto,
  HeartbeatDto,
  JetsonCamerasDto,
  LearningStatusDto,
  MachineRepairOrderDto,
  PlannedStopDto,
  TimelinePageDto,
} from './machine-detail.dto';
import type {
  AvailableJetson,
  CreatePlannedStopCommand,
  FaultRecord,
  JetsonCamera,
  JetsonHealth,
  LearningStatus,
  MachineRepairOrder,
  PlannedStop,
  TimelinePage,
} from './machine-detail.model';
import {
  toAvailableJetson,
  toFaultRecord,
  toJetsonCameras,
  toJetsonHealth,
  toLearningStatus,
  toMachineRepairOrder,
  toPlannedStop,
  toTimelinePage,
} from './machine-detail.mapper';

/**
 * Lectures et ecritures de la fiche machine : tout ce qui porte sur UNE
 * machine sans etre la machine elle-meme.
 *
 * Les appels vers `/jetsons` et `/repair-orders` sont ici, en lecture ou en
 * geste minimal, plutot que dans les domaines de ces ressources : la fiche n'en
 * a besoin que vus depuis la machine.
 */
@Injectable({ providedIn: 'root' })
export class MachineDetailApi {
  private readonly http = inject(HttpClient);

  heartbeat(machineId: string): Observable<JetsonHealth> {
    return this.http
      .get<HeartbeatDto>(`/machines/${machineId}/heartbeat`)
      .pipe(map(toJetsonHealth));
  }

  /** Releves du plus recent au plus ancien, `take` borne a 100 par le serveur. */
  timeline(machineId: string, skip: number, take: number): Observable<TimelinePage> {
    return this.http
      .get<TimelinePageDto>(`/machines/${machineId}/timeline`, { params: toParams({ skip, take }) })
      .pipe(map(toTimelinePage));
  }

  faultHistory(machineId: string, take = 20): Observable<readonly FaultRecord[]> {
    return this.http
      .get<readonly FaultRecordDto[]>(`/machines/${machineId}/fault-history`, {
        params: toParams({ take }),
      })
      .pipe(map((dtos) => dtos.map(toFaultRecord)));
  }

  learningStatus(machineId: string): Observable<LearningStatus | null> {
    return this.http
      .get<LearningStatusDto | null>(`/machines/${machineId}/learning-status`)
      .pipe(map((dto) => (dto ? toLearningStatus(dto) : null)));
  }

  plannedStops(machineId: string): Observable<readonly PlannedStop[]> {
    return this.http
      .get<readonly PlannedStopDto[]>(`/machines/${machineId}/planned-stops`)
      .pipe(map((dtos) => dtos.map(toPlannedStop)));
  }

  /**
   * `machineId` figure AUSSI dans le corps : le schema Joi l'exige, meme si
   * le serveur retient celui de l'URL. Les dates partent en ISO complet — un
   * `datetime-local` sans fuseau serait interprete a l'heure du serveur.
   */
  createPlannedStop(command: CreatePlannedStopCommand): Observable<PlannedStop> {
    return this.http
      .post<PlannedStopDto>(`/machines/${command.machineId}/planned-stops`, {
        machineId: command.machineId,
        type: command.type,
        description: command.description || undefined,
        startAt: command.startAt.toISOString(),
        endAt: command.endAt.toISOString(),
      })
      .pipe(map(toPlannedStop));
  }

  deletePlannedStop(machineId: string, stopId: string): Observable<void> {
    return this.http.delete<void>(`/machines/${machineId}/planned-stops/${stopId}`);
  }

  /**
   * Boitiers libres de la societe DE LA MACHINE, passee explicitement : pour
   * un SUPER_ADMIN, la societe pilotee dans l'en-tete peut etre vide, et le
   * serveur renverrait alors une liste vide.
   */
  availableJetsons(companyId: string): Observable<readonly AvailableJetson[]> {
    return this.http
      .get<readonly AvailableJetsonDto[]>('/jetsons/available', { params: toParams({ companyId }) })
      .pipe(map((dtos) => dtos.map(toAvailableJetson)));
  }

  /**
   * Reclame un boitier detecte par le code d'appairage qu'il affiche, et le
   * lie a la machine en un geste — adoption et allocation comprises.
   */
  claimJetson(code: string, machineId: string): Observable<void> {
    return this.http
      .post<unknown>('/jetsons/claim', { code: code.trim(), machineId })
      .pipe(map(() => undefined));
  }

  bindJetson(jetsonId: string, machineId: string): Observable<void> {
    return this.http
      .post<unknown>(`/jetsons/${jetsonId}/bind`, { machineId })
      .pipe(map(() => undefined));
  }

  unbindJetson(jetsonId: string): Observable<void> {
    return this.http.post<unknown>(`/jetsons/${jetsonId}/unbind`, {}).pipe(map(() => undefined));
  }

  /** Ordres de la machine, du plus recent au plus ancien (lecture seule). */
  repairOrders(machineId: string): Observable<readonly MachineRepairOrder[]> {
    return this.http
      .get<readonly MachineRepairOrderDto[]>('/repair-orders', tenantScoped({ machineId }))
      .pipe(map((dtos) => dtos.map(toMachineRepairOrder)));
  }

  /**
   * Cameras declarees par le boitier, lues sur le boitier lui-meme (reseau
   * local). URL absolue : ni prefixe d'API ni jeton n'y sont ajoutes par les
   * intercepteurs.
   */
  cameras(jetsonIp: string): Observable<readonly JetsonCamera[]> {
    return this.http
      .get<JetsonCamerasDto>(`http://${jetsonIp}:8080/api/cameras`)
      .pipe(map((dto) => toJetsonCameras(dto, jetsonIp)));
  }
}
