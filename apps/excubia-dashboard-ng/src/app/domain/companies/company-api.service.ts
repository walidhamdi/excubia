import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import type { Company, CompanyCreated, CreateCompanyCommand } from './company.model';
import type { CompanyCreatedDto, CompanyDto } from './company.dto';
import { toCompany, toCompanyCreated } from './company.mapper';

/**
 * Transport des societes.
 *
 * Ce service vit dans `core/` et non dans la feature `companies` parce que le
 * selecteur de societe du shell en depend : le placer dans la feature
 * obligerait le core a dependre d'une feature, inversion que l'architecture
 * interdit. La feature `companies` le consomme comme tout le monde et ajoute
 * par-dessus son store, sa facade et ses ecrans.
 */
@Injectable({ providedIn: 'root' })
export class CompanyApiService {
  private readonly http = inject(HttpClient);

  list(): Observable<readonly Company[]> {
    return this.http.get<readonly CompanyDto[]>('/companies').pipe(map((dtos) => dtos.map(toCompany)));
  }

  create(command: CreateCompanyCommand): Observable<CompanyCreated> {
    return this.http.post<CompanyCreatedDto>('/companies', command).pipe(map(toCompanyCreated));
  }
}
