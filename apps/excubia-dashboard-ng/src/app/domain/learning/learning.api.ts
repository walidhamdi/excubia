import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import type { SetLearningModeCommand } from './learning.model';

@Injectable({ providedIn: 'root' })
export class LearningApi {
  private readonly http = inject(HttpClient);

  /**
   * `POST /machines/:id/learning-mode` — `learningModeSchema` : `mode` et
   * `durationDays` seulement. La duree n'a de sens qu'en apprentissage : on ne
   * l'envoie pas pour `ACTIVE`.
   */
  setMode(command: SetLearningModeCommand): Observable<void> {
    const withDuration = command.mode !== 'ACTIVE' && command.durationDays;
    return this.http
      .post<unknown>(`/machines/${command.machineId}/learning-mode`, {
        mode: command.mode,
        ...(withDuration ? { durationDays: command.durationDays } : {}),
      })
      .pipe(map(() => undefined));
  }
}
