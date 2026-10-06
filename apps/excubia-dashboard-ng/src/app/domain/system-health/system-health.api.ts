import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, catchError, forkJoin, map, of } from 'rxjs';
import { tenantScoped } from '@core/http/http-context';
import type { HeartbeatDto, MlStatusDto, SystemHealthDto } from './system-health.dto';
import type { SystemHealth } from './system-health.model';
import { toSystemHealth } from './system-health.mapper';

@Injectable({ providedIn: 'root' })
export class SystemHealthApi {
  private readonly http = inject(HttpClient);

  /**
   * Sante serveur + heartbeats, en PARALLELE (forkJoin), pas en sequence.
   *
   * `withHeartbeats` : `/machines/heartbeats` exige `machine:read`, que
   * `systemhealth:read` n'implique pas. Sans ce droit, ou si l'appel echoue,
   * la page s'affiche quand meme — seulement sans constantes boitier.
   *
   * `/ml/status` degrade de la meme facon : s'il echoue, la carte « Modele IA »
   * dit « etat inconnu » et le reste de la page tient.
   */
  load(withHeartbeats: boolean): Observable<SystemHealth> {
    const heartbeats$ = withHeartbeats
      ? this.http
          .get<readonly HeartbeatDto[]>('/machines/heartbeats', tenantScoped())
          .pipe(catchError(() => of([] as readonly HeartbeatDto[])))
      : of([] as readonly HeartbeatDto[]);
    const ml$ = this.http
      .get<MlStatusDto>('/ml/status', tenantScoped())
      .pipe(catchError(() => of(null)));
    return forkJoin([
      this.http.get<SystemHealthDto>('/analytics/health', tenantScoped()),
      heartbeats$,
      ml$,
    ]).pipe(map(([health, hbs, ml]) => toSystemHealth(health, hbs, ml)));
  }
}
