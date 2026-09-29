import { Injectable, inject } from '@angular/core';
import { tenantScoped } from '@core/http/http-context';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import type { CreateZoneCommand, RenameZoneCommand, Zone } from './zone.model';
import type { ZoneDto } from './zone.dto';
import { toZone } from './zone.mapper';

/**
 * Vit dans `core/` parce que la feature `machines` en depend (liste des zones
 * assignables) : l'heberger dans la feature `zones` creerait une dependance
 * feature -> feature, que l'architecture interdit.
 *
 * Le `?companyId=` du selecteur SUPER_ADMIN est ajoute par le tenantInterceptor
 * — ce service n'a pas a le connaitre.
 */
@Injectable({ providedIn: 'root' })
export class ZoneApiService {
  private readonly http = inject(HttpClient);

  list(): Observable<readonly Zone[]> {
    return this.http.get<readonly ZoneDto[]>('/zones', tenantScoped()).pipe(map((dtos) => dtos.map(toZone)));
  }

  create(command: CreateZoneCommand): Observable<Zone> {
    return this.http
      .post<ZoneDto>('/zones', { name: command.name, companyId: command.companyId ?? undefined })
      .pipe(map(toZone));
  }

  rename(command: RenameZoneCommand): Observable<Zone> {
    return this.http.put<ZoneDto>(`/zones/${command.id}`, { name: command.name }).pipe(map(toZone));
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`/zones/${id}`);
  }
}
