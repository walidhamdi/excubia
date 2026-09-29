import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import type { PlannedStopDto } from './planned-stop.dto';
import type { CreatePlannedStopCommand, PlannedStop } from './planned-stop.model';
import { toCreatePlannedStopBody, toPlannedStop } from './planned-stop.mapper';

/**
 * Arrets planifies.
 *
 * `GET /escalation/planned-stops` n'accepte PAS `?companyId=` (seulement
 * `machineId`) : la liste n'est donc pas `tenantScoped`. Pour un SUPER_ADMIN
 * elle couvre toutes les societes, et le filtrage par societe pilotee se fait
 * cote client sur `companyId` de la machine embarquee.
 */
@Injectable({ providedIn: 'root' })
export class PlannedStopsApi {
  private readonly http = inject(HttpClient);

  list(): Observable<readonly PlannedStop[]> {
    return this.http
      .get<readonly PlannedStopDto[]>('/escalation/planned-stops')
      .pipe(map((dtos) => dtos.map(toPlannedStop)));
  }

  create(command: CreatePlannedStopCommand): Observable<PlannedStop> {
    return this.http
      .post<PlannedStopDto>('/escalation/planned-stops', toCreatePlannedStopBody(command))
      .pipe(map(toPlannedStop));
  }

  remove(id: string): Observable<void> {
    return this.http.delete<unknown>(`/escalation/planned-stops/${id}`).pipe(map(() => undefined));
  }
}
