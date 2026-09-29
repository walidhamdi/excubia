import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { tenantScoped } from '@core/http/http-context';
import type { EventDto } from './event.dto';
import type { SensorEvent } from './event.model';
import { toSensorEvent } from './event.mapper';

@Injectable({ providedIn: 'root' })
export class EventsApi {
  private readonly http = inject(HttpClient);

  /**
   * Derniers releves d'une machine, tous capteurs, du plus recent au plus
   * ancien (tri serveur sur l'ingestion). Sert a amorcer les courbes avant que
   * le temps reel ne prenne le relais.
   */
  recentForMachine(machineId: string, limit: number): Observable<readonly SensorEvent[]> {
    return this.http
      .get<readonly EventDto[]>('/events', tenantScoped({ machineId, limit }))
      .pipe(map((dtos) => dtos.map(toSensorEvent)));
  }
}
