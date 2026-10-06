import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, forkJoin, map } from 'rxjs';
import { tenantScoped } from '@core/http/http-context';
import { OPEN_TICKET_STATUSES } from '@shared/labels';
import type { GroupedOrdersDto, KpisDto, UserOptionDto } from './analytics.dto';
import type { AnalyticsKpis, KpiQuery, RepairOrderDigest, UserOption } from './analytics.model';
import {
  toAnalyticsKpis,
  toKpiParams,
  toRepairOrderDigest,
  toUserOptions,
} from './analytics.mapper';

/**
 * Lectures agregees : KPI, synthese des ordres de reparation, liste des
 * intervenants pour les filtres. Tous ces endpoints acceptent `?companyId=`
 * (selecteur SUPER_ADMIN).
 *
 * Les ordres et le personnel appartiennent a d'autres domaines : on n'en lit
 * ici que des projections minimales, en lecture seule.
 */
@Injectable({ providedIn: 'root' })
export class AnalyticsApi {
  private readonly http = inject(HttpClient);

  kpis(query: KpiQuery): Observable<AnalyticsKpis> {
    return this.http
      .get<KpisDto>('/analytics/kpis', tenantScoped(toKpiParams(query)))
      .pipe(map(toAnalyticsKpis));
  }

  /**
   * Machines ayant des ordres, les plus prioritaires d'abord.
   *
   * `/repair-orders/grouped` agrege en SQL et pagine : 5 lignes coutent 5
   * lignes. La liste plate `/repair-orders` renverrait TOUT l'historique avec
   * ses relations, pour n'en afficher que cinq.
   */
  repairOrderDigest(pageSize: number): Observable<RepairOrderDigest> {
    return this.http
      .get<GroupedOrdersDto>('/repair-orders/grouped', tenantScoped({ page: 0, pageSize }))
      .pipe(map(toRepairOrderDigest));
  }

  /**
   * Nombre d'ordres dans `statuses` — par defaut, ceux encore a traiter.
   *
   * Le filtre `status` n'accepte qu'une valeur : une requete par statut, en
   * parallele, chacune reduite a une ligne — seul `totalOrders` est lu.
   */
  openRepairOrderCount(statuses: readonly string[] = OPEN_TICKET_STATUSES): Observable<number> {
    return forkJoin(
      statuses.map((status) =>
        this.http
          .get<GroupedOrdersDto>(
            '/repair-orders/grouped',
            tenantScoped({ status, page: 0, pageSize: 1 }),
          )
          .pipe(map((dto) => dto.totalOrders ?? 0)),
      ),
    ).pipe(map((counts) => counts.reduce((sum, count) => sum + count, 0)));
  }

  /** Comptes de la societe, pour le filtre « technicien ». */
  users(): Observable<readonly UserOption[]> {
    return this.http
      .get<readonly UserOptionDto[]>('/users', tenantScoped())
      .pipe(map(toUserOptions));
  }
}
