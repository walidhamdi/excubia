import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { tenantScoped } from '@core/http/http-context';
import type { CoverageDto, EscalationRuleDto, EscalationStatusDto, RecipientDto } from './escalation.dto';
import type {
  AddLevelCommand,
  CoverageReport,
  CreateRuleCommand,
  EscalationRule,
  EscalationStatus,
  LevelCommand,
  Recipient,
  SaveRuleCommand,
} from './escalation.model';
import { toCoverageReport, toEscalationRule, toEscalationStatus, toRecipient, toRuleBody } from './escalation.mapper';

const levelBody = (command: LevelCommand) => ({
  name: command.name.trim(),
  level: command.level,
  delayMinutes: command.delayMinutes,
  maxAttempts: command.maxAttempts,
  remindPrevious: command.remindPrevious,
  channels: [...command.channels],
  userIds: [...command.userIds],
});

@Injectable({ providedIn: 'root' })
export class EscalationApi {
  private readonly http = inject(HttpClient);

  listRules(): Observable<readonly EscalationRule[]> {
    return this.http
      .get<readonly EscalationRuleDto[]>('/escalation/rules', tenantScoped())
      .pipe(map((dtos) => dtos.map(toEscalationRule)));
  }

  createRule(command: CreateRuleCommand): Observable<EscalationRule> {
    return this.http.post<EscalationRuleDto>('/escalation/rules', toRuleBody(command)).pipe(map(toEscalationRule));
  }

  updateRule(id: string, command: SaveRuleCommand): Observable<EscalationRule> {
    return this.http
      .put<EscalationRuleDto>(`/escalation/rules/${id}`, toRuleBody(command))
      .pipe(map(toEscalationRule));
  }

  deleteRule(id: string): Observable<void> {
    return this.http.delete<unknown>(`/escalation/rules/${id}`).pipe(map(() => undefined));
  }

  /** La reponse ne porte pas les destinataires : l'appelant relit les regles. */
  addLevel(command: AddLevelCommand): Observable<void> {
    return this.http
      .post<unknown>('/escalation/levels', { ruleId: command.ruleId, ...levelBody(command) })
      .pipe(map(() => undefined));
  }

  updateLevel(id: string, command: LevelCommand): Observable<void> {
    return this.http.put<unknown>(`/escalation/levels/${id}`, levelBody(command)).pipe(map(() => undefined));
  }

  deleteLevel(id: string): Observable<void> {
    return this.http.delete<unknown>(`/escalation/levels/${id}`).pipe(map(() => undefined));
  }

  /** Etat de l'echelle d'un ordre et son historique (verifie cote serveur : meme societe). */
  ticketStatus(orderId: string): Observable<EscalationStatus> {
    return this.http
      .get<EscalationStatusDto>(`/escalation/tickets/${encodeURIComponent(orderId)}/status`)
      .pipe(map(toEscalationStatus));
  }

  coverage(): Observable<CoverageReport> {
    return this.http.get<CoverageDto>('/escalation/coverage', tenantScoped()).pipe(map(toCoverageReport));
  }

  /**
   * Destinataires possibles (`GET /users`, lecture seule).
   *
   * Ici plutot qu'emprunte au domaine `staff` : l'escalade n'a besoin que de
   * l'identite et des zones, et ne doit pas suivre l'evolution du modele de
   * personnel.
   */
  listRecipients(): Observable<readonly Recipient[]> {
    return this.http
      .get<readonly RecipientDto[]>('/users', tenantScoped())
      .pipe(map((dtos) => dtos.map(toRecipient).sort((a, b) => a.name.localeCompare(b.name, 'fr'))));
  }
}
