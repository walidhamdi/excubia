import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { tenantScoped } from '@core/http/http-context';
import type { KnowledgeEntryDto, KnowledgeInterventionsDto, KnowledgeMachineDto } from './knowledge.dto';
import type {
  KnowledgeDraft,
  KnowledgeEntry,
  KnowledgeFilterOptions,
  KnowledgeFilters,
  KnowledgeInterventions,
} from './knowledge.model';
import { toFilterOptions, toKnowledgeBody, toKnowledgeEntry, toKnowledgeInterventions } from './knowledge.mapper';

/**
 * Transport de la base de connaissances.
 *
 * `GET /knowledge` et `GET /knowledge/machines` acceptent `?companyId=` (selecteur
 * SUPER_ADMIN) ; les routes par id sont bornees par le serveur (404 hors societe).
 */
@Injectable({ providedIn: 'root' })
export class KnowledgeApi {
  private readonly http = inject(HttpClient);

  list(filters: KnowledgeFilters): Observable<readonly KnowledgeEntry[]> {
    return this.http
      .get<readonly KnowledgeEntryDto[]>(
        '/knowledge',
        tenantScoped({ brand: filters.brand, errorCode: filters.errorCode, machineType: filters.machineType }),
      )
      .pipe(map((dtos) => dtos.map(toKnowledgeEntry)));
  }

  filterOptions(): Observable<KnowledgeFilterOptions> {
    return this.http.get<readonly KnowledgeMachineDto[]>('/knowledge/machines', tenantScoped()).pipe(map(toFilterOptions));
  }

  get(id: string): Observable<KnowledgeEntry> {
    return this.http.get<KnowledgeEntryDto>(`/knowledge/${encodeURIComponent(id)}`).pipe(map(toKnowledgeEntry));
  }

  interventions(id: string): Observable<KnowledgeInterventions> {
    return this.http
      .get<KnowledgeInterventionsDto>(`/knowledge/${encodeURIComponent(id)}/interventions`)
      .pipe(map(toKnowledgeInterventions));
  }

  create(draft: KnowledgeDraft): Observable<KnowledgeEntry> {
    return this.http.post<KnowledgeEntryDto>('/knowledge', toKnowledgeBody(draft)).pipe(map(toKnowledgeEntry));
  }

  update(id: string, draft: KnowledgeDraft): Observable<KnowledgeEntry> {
    return this.http
      .put<KnowledgeEntryDto>(`/knowledge/${encodeURIComponent(id)}`, toKnowledgeBody(draft))
      .pipe(map(toKnowledgeEntry));
  }

  addSolution(id: string, solution: string): Observable<KnowledgeEntry> {
    return this.http
      .post<KnowledgeEntryDto>(`/knowledge/${encodeURIComponent(id)}/solutions`, { solution: solution.trim() })
      .pipe(map(toKnowledgeEntry));
  }

  /** Par position : le serveur retire l'element a cet index. */
  removeSolution(id: string, index: number): Observable<KnowledgeEntry> {
    return this.http
      .delete<KnowledgeEntryDto>(`/knowledge/${encodeURIComponent(id)}/solutions/${index}`)
      .pipe(map(toKnowledgeEntry));
  }

  /** `validatedBy` est un NOM affiche, pas un identifiant (colonne texte). */
  validate(id: string, validatedBy: string): Observable<KnowledgeEntry> {
    return this.http
      .post<KnowledgeEntryDto>(`/knowledge/${encodeURIComponent(id)}/validate`, { validatedBy })
      .pipe(map(toKnowledgeEntry));
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`/knowledge/${encodeURIComponent(id)}`);
  }
}
