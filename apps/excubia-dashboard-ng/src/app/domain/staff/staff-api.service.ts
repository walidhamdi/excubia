import { Injectable, inject } from '@angular/core';
import { tenantScoped } from '@core/http/http-context';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import type { CreateStaffMemberCommand, StaffMember } from './staff-member.model';
import type { StaffMemberDto } from './staff.dto';
import { toStaffMember } from './staff.mapper';

/**
 * Vit dans `core/` parce que la feature `machines` en depend : pour assigner
 * un technicien a une machine, il lui faut la liste du personnel.
 */
@Injectable({ providedIn: 'root' })
export class StaffApiService {
  private readonly http = inject(HttpClient);

  list(): Observable<readonly StaffMember[]> {
    return this.http.get<readonly StaffMemberDto[]>('/users', tenantScoped()).pipe(map((dtos) => dtos.map(toStaffMember)));
  }

  create(command: CreateStaffMemberCommand): Observable<StaffMember> {
    return this.http
      .post<StaffMemberDto>('/users', {
        name: command.name,
        email: command.email,
        password: command.password,
        role: command.role,
        phone: command.phone ?? undefined,
        // Le serveur attend encore la chaine de libelles ; la conversion reste
        // confinee ici, en miroir du mapper de lecture.
        zone: command.zoneLabels.join(','),
        skills: command.skills,
        companyId: command.companyId ?? undefined,
      })
      .pipe(map(toStaffMember));
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`/users/${id}`);
  }
}
