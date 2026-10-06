import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { tenantScoped } from '@core/http/http-context';
import type {
  DetectedJetsonDto,
  JetsonAssignmentDto,
  JetsonCommandResultDto,
  JetsonDto,
  JetsonSensorsDto,
} from './jetsons.dto';
import type {
  AdoptJetsonCommand,
  DeclareJetsonCommand,
  DetectedJetson,
  Jetson,
  JetsonAssignment,
  JetsonCommand,
  JetsonCommandResult,
  JetsonSensorReport,
} from './jetsons.model';
import {
  toAdoptBody,
  toCommandResult,
  toDeclareBody,
  toDetectedJetson,
  toJetson,
  toJetsonAssignment,
  toSensorReport,
} from './jetsons.mapper';

/**
 * Transport de la flotte de boitiers.
 *
 * Seules `GET /jetsons` et `GET /jetsons/available` acceptent `?companyId=` ;
 * les autres routes agissent sur un boitier designe par son id, que le
 * serveur verifie lui-meme (404 hors societe).
 */
@Injectable({ providedIn: 'root' })
export class JetsonsApi {
  private readonly http = inject(HttpClient);

  list(): Observable<readonly Jetson[]> {
    return this.http.get<readonly JetsonDto[]>('/jetsons', tenantScoped()).pipe(map((dtos) => dtos.map(toJetson)));
  }

  get(id: string): Observable<Jetson> {
    return this.http.get<JetsonDto>(`/jetsons/${encodeURIComponent(id)}`).pipe(map(toJetson));
  }

  detected(): Observable<readonly DetectedJetson[]> {
    return this.http
      .get<readonly DetectedJetsonDto[]>('/jetsons/detected')
      .pipe(map((dtos) => dtos.map(toDetectedJetson)));
  }

  /** Detectes du reseau de l'admin d'usine (sans code d'appairage). */
  detectedNearby(): Observable<readonly DetectedJetson[]> {
    return this.http
      .get<readonly DetectedJetsonDto[]>('/jetsons/detected/nearby')
      .pipe(map((dtos) => dtos.map(toDetectedJetson)));
  }

  /** Adoption par l'admin d'usine : toujours dans SA societe. */
  adoptNearby(matricule: string, label: string | null): Observable<Jetson> {
    return this.http
      .post<JetsonDto>(`/jetsons/detected/${encodeURIComponent(matricule)}/adopt`, { label: label ?? '' })
      .pipe(map(toJetson));
  }

  declare(command: DeclareJetsonCommand): Observable<Jetson> {
    return this.http.post<JetsonDto>('/jetsons', toDeclareBody(command)).pipe(map(toJetson));
  }

  adopt(command: AdoptJetsonCommand): Observable<Jetson> {
    return this.http.post<JetsonDto>('/jetsons/adopt', toAdoptBody(command)).pipe(map(toJetson));
  }

  /**
   * Jeton d'enrolement de la societe (enrolement automatique des boitiers).
   * `companyId` n'est lu que pour un SUPER_ADMIN.
   */
  enrollmentToken(companyId: string | null): Observable<string> {
    const params = companyId ? new HttpParams().set('companyId', companyId) : undefined;
    return this.http
      .get<{ enrollmentToken: string }>('/jetsons/enrollment-token', { params })
      .pipe(map((dto) => dto.enrollmentToken));
  }

  dismissDetected(matricule: string): Observable<void> {
    return this.http.delete<void>(`/jetsons/detected/${encodeURIComponent(matricule)}`);
  }

  /** Seul le libelle est modifiable ; vide = retour au matricule. */
  rename(id: string, label: string | null): Observable<Jetson> {
    return this.http
      .patch<JetsonDto>(`/jetsons/${encodeURIComponent(id)}`, { label: label?.trim() || null })
      .pipe(map(toJetson));
  }

  /** `companyId: null` renvoie le boitier au pool plateforme. */
  allocate(id: string, companyId: string | null): Observable<Jetson> {
    return this.http
      .post<JetsonDto>(`/jetsons/${encodeURIComponent(id)}/allocate`, { companyId })
      .pipe(map(toJetson));
  }

  bind(id: string, machineId: string): Observable<Jetson> {
    return this.http.post<JetsonDto>(`/jetsons/${encodeURIComponent(id)}/bind`, { machineId }).pipe(map(toJetson));
  }

  unbind(id: string): Observable<Jetson> {
    // Aucun schema Joi sur cette route : corps vide.
    return this.http.post<JetsonDto>(`/jetsons/${encodeURIComponent(id)}/unbind`, {}).pipe(map(toJetson));
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`/jetsons/${encodeURIComponent(id)}`);
  }

  sensors(id: string): Observable<JetsonSensorReport> {
    return this.http.get<JetsonSensorsDto>(`/jetsons/${encodeURIComponent(id)}/sensors`).pipe(map(toSensorReport));
  }

  history(id: string): Observable<readonly JetsonAssignment[]> {
    return this.http
      .get<readonly JetsonAssignmentDto[]>(`/jetsons/${encodeURIComponent(id)}/history`)
      .pipe(map((dtos) => dtos.map(toJetsonAssignment)));
  }

  command(id: string, command: JetsonCommand): Observable<JetsonCommandResult> {
    return this.http
      .post<JetsonCommandResultDto>(`/jetsons/${encodeURIComponent(id)}/command`, { command })
      .pipe(map(toCommandResult));
  }
}
