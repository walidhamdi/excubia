import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { tenantScoped } from '@core/http/http-context';
import type { MlAccuracyDto } from './ml.dto';
import type { MlHealth } from './ml.model';
import { toMlHealth } from './ml.mapper';

@Injectable({ providedIn: 'root' })
export class MlApi {
  private readonly http = inject(HttpClient);

  /** `from` ISO ; le serveur prend 30 jours par defaut et valide les bornes (400 sinon). */
  health(from: string, to?: string): Observable<MlHealth> {
    return this.http
      .get<MlAccuracyDto>('/ml/accuracy', tenantScoped({ from, to }))
      .pipe(map(toMlHealth));
  }
}
