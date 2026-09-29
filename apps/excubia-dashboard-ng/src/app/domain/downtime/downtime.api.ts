import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { tenantScoped } from '@core/http/http-context';
import type { CurrentStateDto, DowntimeSummaryDto, StateSpanDto } from './downtime.dto';
import type { CurrentState, DowntimeSummary, DowntimeWindow, StateSpan } from './downtime.model';
import { toCurrentState, toDowntimeSummary, toStateSpan } from './downtime.mapper';

/**
 * Temps d'arret mesure (`/downtime`).
 *
 * `summary` et `spans` exigent `analytics:read` ; `current` seulement
 * `machine:read`. Les deux familles echouent donc independamment, et
 * l'appelant doit garder leurs erreurs separees.
 */
@Injectable({ providedIn: 'root' })
export class DowntimeApi {
  private readonly http = inject(HttpClient);

  summary(machineId: string, window: DowntimeWindow): Observable<DowntimeSummary> {
    return this.http
      .get<DowntimeSummaryDto>(
        '/downtime/summary',
        tenantScoped({ machineId, ...isoWindow(window) }),
      )
      .pipe(map(toDowntimeSummary));
  }

  /** Du plus recemment ouvert au plus ancien ; `limit` borne a 1000 par le serveur. */
  spans(
    machineId: string,
    window: DowntimeWindow,
    limit: number,
  ): Observable<readonly StateSpan[]> {
    return this.http
      .get<readonly StateSpanDto[]>(
        '/downtime/spans',
        tenantScoped({ machineId, limit, ...isoWindow(window) }),
      )
      .pipe(map((dtos) => dtos.map(toStateSpan)));
  }

  current(machineId: string): Observable<CurrentState> {
    return this.http
      .get<CurrentStateDto>(`/downtime/machines/${machineId}/current`)
      .pipe(map((dto) => toCurrentState(dto, Date.now())));
  }
}

const isoWindow = (window: DowntimeWindow) => ({
  from: new Date(window.from).toISOString(),
  to: new Date(window.to).toISOString(),
});
