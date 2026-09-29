import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { tenantScoped, toParams } from '@core/http/http-context';
import type {
  EscalationNotificationDto,
  FaultHistoryItemDto,
  GroupedOrdersPageDto,
  KnowledgeEntryDto,
  RepairOrderDto,
} from './repair-order.dto';
import type {
  EscalationNotice,
  GroupedOrdersPage,
  GroupedOrdersQuery,
  KnowledgeSuggestion,
  PreviousFix,
  RepairOrder,
  ResolveCommand,
} from './repair-order.model';
import {
  toEscalationNotice,
  toGroupedOrdersPage,
  toKnowledgeSuggestion,
  toPreviousFix,
  toRepairOrder,
  toResolveBody,
} from './repair-order.mapper';

/**
 * Ordres de reparation, et les trois lectures annexes du detail (historique
 * d'escalade, base de connaissances, historique de pannes) : lecture seule,
 * limitee a ce dont l'ecran d'un ordre a besoin.
 *
 * `tenantScoped` uniquement sur les listes dont le controleur lit `companyId`.
 */
@Injectable({ providedIn: 'root' })
export class RepairOrdersApi {
  private readonly http = inject(HttpClient);

  list(status?: string | null): Observable<readonly RepairOrder[]> {
    return this.http
      .get<readonly RepairOrderDto[]>('/repair-orders', tenantScoped({ status }))
      .pipe(map((dtos) => dtos.map(toRepairOrder)));
  }

  listByMachine(machineId: string): Observable<readonly RepairOrder[]> {
    return this.http
      .get<readonly RepairOrderDto[]>('/repair-orders', tenantScoped({ machineId }))
      .pipe(map((dtos) => dtos.map(toRepairOrder)));
  }

  grouped(query: GroupedOrdersQuery): Observable<GroupedOrdersPage> {
    return this.http
      .get<GroupedOrdersPageDto>(
        '/repair-orders/grouped',
        tenantScoped({
          page: query.page,
          pageSize: query.pageSize,
          status: query.status,
          priority: query.priority,
          search: query.search.trim(),
        }),
      )
      .pipe(map(toGroupedOrdersPage));
  }

  /** Le serveur repond `200 null` pour un ordre introuvable ou hors societe. */
  get(id: string): Observable<RepairOrder | null> {
    return this.http
      .get<RepairOrderDto | null>(`/repair-orders/${encodeURIComponent(id)}`)
      .pipe(map((dto) => (dto ? toRepairOrder(dto) : null)));
  }

  accept(id: string): Observable<unknown> {
    return this.http.post(`/repair-orders/${encodeURIComponent(id)}/accept`, {});
  }

  start(id: string): Observable<unknown> {
    return this.http.put(`/repair-orders/${encodeURIComponent(id)}/start`, {});
  }

  assign(id: string, userId: string): Observable<unknown> {
    return this.http.put(`/repair-orders/${encodeURIComponent(id)}/assign`, { userId });
  }

  resolve(id: string, command: ResolveCommand, photos: readonly string[], audioUrl: string | null): Observable<unknown> {
    return this.http.put(`/repair-orders/${encodeURIComponent(id)}/resolve`, toResolveBody(command, photos, audioUrl));
  }

  close(id: string): Observable<unknown> {
    return this.http.put(`/repair-orders/${encodeURIComponent(id)}/close`, {});
  }

  escalationHistory(orderId: string): Observable<readonly EscalationNotice[]> {
    return this.http
      .get<readonly EscalationNotificationDto[]>(`/escalation/history/${encodeURIComponent(orderId)}`)
      .pipe(map((dtos) => (dtos ?? []).map(toEscalationNotice)));
  }

  /** Filtre serveur sur le seul code : le choix type/marque se fait apres (`pickKnowledgeSuggestion`). */
  knowledgeFor(errorCode: string): Observable<readonly KnowledgeSuggestion[]> {
    return this.http
      .get<readonly KnowledgeEntryDto[]>('/knowledge', tenantScoped({ errorCode }))
      .pipe(map((dtos) => dtos.map(toKnowledgeSuggestion)));
  }

  faultHistory(machineId: string, take = 20): Observable<readonly PreviousFix[]> {
    return this.http
      .get<readonly FaultHistoryItemDto[]>(`/machines/${encodeURIComponent(machineId)}/fault-history`, {
        params: toParams({ take }),
      })
      .pipe(map((dtos) => dtos.map(toPreviousFix)));
  }
}
