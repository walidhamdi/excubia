import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { tenantScoped } from '@core/http/http-context';
import type { AccessRoleDto, PermissionCatalogueDto } from './role.dto';
import type { AccessRole, CreateRoleCommand, PermissionCatalogue, SaveRoleCommand } from './role.model';
import { toAccessRole, toPermissionCatalogue, toRoleBody } from './role.mapper';

@Injectable({ providedIn: 'root' })
export class RolesApi {
  private readonly http = inject(HttpClient);

  /** Roles systeme + roles personnalises de la societe (pilotee, pour un SUPER_ADMIN). */
  list(): Observable<readonly AccessRole[]> {
    return this.http
      .get<readonly AccessRoleDto[]>('/roles', tenantScoped())
      .pipe(map((dtos) => dtos.map(toAccessRole)));
  }

  /** Catalogue des permissions possibles — sans donnee client, donc sans `companyId`. */
  catalogue(): Observable<PermissionCatalogue> {
    return this.http.get<PermissionCatalogueDto>('/roles/catalogue').pipe(map(toPermissionCatalogue));
  }

  create(command: CreateRoleCommand): Observable<AccessRole> {
    return this.http.post<AccessRoleDto>('/roles', toRoleBody(command)).pipe(map(toAccessRole));
  }

  update(id: string, command: SaveRoleCommand): Observable<void> {
    return this.http.put<unknown>(`/roles/${id}`, toRoleBody(command)).pipe(map(() => undefined));
  }

  /** Role systeme : retour aux permissions definies par le code. */
  reset(id: string): Observable<void> {
    return this.http.post<unknown>(`/roles/${id}/reset`, {}).pipe(map(() => undefined));
  }

  remove(id: string): Observable<void> {
    return this.http.delete<unknown>(`/roles/${id}`).pipe(map(() => undefined));
  }
}
