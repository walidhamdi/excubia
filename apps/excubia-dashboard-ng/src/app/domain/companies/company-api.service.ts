import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import type { Company, CompanyCreated, CreateCompanyCommand, UpdateCompanyCommand } from './company.model';
import type { CompanyCreatedDto, CompanyDto, RotatedEnrollmentTokenDto } from './company.dto';
import { toCompany, toCompanyCreated } from './company.mapper';

/**
 * Transport des societes.
 *
 * Aucune requete n'est scopee (`tenantScoped`) : ce sont des routes de
 * plateforme, et le schema Joi refuserait un `?companyId=`.
 *
 * `update` renvoie le DTO brut : sans `_count`, le mapper seul remettrait les
 * compteurs a zero ; le store fusionne via `mergeCompanyUpdate`.
 */
@Injectable({ providedIn: 'root' })
export class CompanyApiService {
  private readonly http = inject(HttpClient);

  list(): Observable<readonly Company[]> {
    return this.http.get<readonly CompanyDto[]>('/companies').pipe(map((dtos) => dtos.map(toCompany)));
  }

  create(command: CreateCompanyCommand): Observable<CompanyCreated> {
    // Corps reconstruit champ par champ : Joi refuse toute cle inconnue.
    return this.http
      .post<CompanyCreatedDto>('/companies', {
        name: command.name,
        admin: { name: command.admin.name, email: command.admin.email, password: command.admin.password },
      })
      .pipe(map(toCompanyCreated));
  }

  update(command: UpdateCompanyCommand): Observable<CompanyDto> {
    return this.http.put<CompanyDto>(`/companies/${command.id}`, {
      name: command.name,
      isActive: command.isActive,
    });
  }

  /** Invalide l'ancien jeton pour tous les Jetson qui le detiennent ; renvoie le nouveau. */
  rotateEnrollmentToken(id: string): Observable<string> {
    return this.http
      .post<RotatedEnrollmentTokenDto>(`/companies/${id}/rotate-enrollment-token`, {})
      .pipe(map((dto) => dto.enrollmentToken));
  }
}
