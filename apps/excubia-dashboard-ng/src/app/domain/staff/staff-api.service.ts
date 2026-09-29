import { Injectable, inject } from '@angular/core';
import { tenantScoped } from '@core/http/http-context';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import type {
  AssignableRole,
  CreateStaffMemberCommand,
  StaffMember,
  UpdateStaffMemberCommand,
} from './staff-member.model';
import type { AccessRoleDto, StaffMemberDto } from './staff.dto';
import { toAssignableRole, toStaffMember, toZoneField } from './staff.mapper';

/**
 * Transport du personnel. Partage : la feature `machines` s'en sert pour
 * lister les techniciens assignables.
 *
 * Les corps sont reconstruits champ par champ : Joi refuse toute cle inconnue,
 * et `PUT /users/:id` ne doit recevoir ni `id`, ni `companyId`, ni `role`.
 */
@Injectable({ providedIn: 'root' })
export class StaffApiService {
  private readonly http = inject(HttpClient);

  list(): Observable<readonly StaffMember[]> {
    return this.http
      .get<readonly StaffMemberDto[]>('/users', tenantScoped())
      .pipe(map((dtos) => dtos.map(toStaffMember)));
  }

  /** Relecture d'une fiche (apres une attribution de role, qui ne la renvoie pas). */
  get(id: string): Observable<StaffMember> {
    return this.http.get<StaffMemberDto>(`/users/${id}`).pipe(map(toStaffMember));
  }

  create(command: CreateStaffMemberCommand): Observable<StaffMember> {
    return this.http
      .post<StaffMemberDto>('/users', {
        name: command.name,
        email: command.email,
        password: command.password,
        role: command.role ?? undefined,
        phone: command.phone ?? undefined,
        zone: toZoneField(command.zoneLabels),
        skills: command.skills,
        companyId: command.companyId ?? undefined,
      })
      .pipe(map(toStaffMember));
  }

  update(command: UpdateStaffMemberCommand): Observable<StaffMember> {
    return this.http
      .put<StaffMemberDto>(`/users/${command.id}`, {
        name: command.name,
        email: command.email,
        // `null` efface le numero ; le schema l'accepte explicitement.
        phone: command.phone,
        password: command.password || undefined,
        zone: toZoneField(command.zoneLabels),
        skills: command.skills,
      })
      .pipe(map(toStaffMember));
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`/users/${id}`);
  }

  /**
   * Roles attribuables (systeme + personnalises de la societe pilotee).
   * Lecture seule : la gestion des roles appartient a la feature Reglages.
   */
  listRoles(): Observable<readonly AssignableRole[]> {
    return this.http
      .get<readonly AccessRoleDto[]>('/roles', tenantScoped())
      .pipe(map((dtos) => dtos.map(toAssignableRole)));
  }

  /** `role:assign` — distinct de `user:update`. */
  assignRole(userId: string, roleId: string): Observable<void> {
    return this.http.post<unknown>(`/roles/assign/${userId}`, { roleId }).pipe(map(() => undefined));
  }
}
