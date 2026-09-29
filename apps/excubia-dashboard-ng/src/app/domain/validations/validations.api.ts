import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { tenantScoped, toParams } from '@core/http/http-context';
import type { ValidationRequestDto } from './validation.dto';
import type { AnswerCommand, ValidationRequest } from './validation.model';
import { toAnswerBody, toValidationRequest } from './validation.mapper';

@Injectable({ providedIn: 'root' })
export class ValidationsApi {
  private readonly http = inject(HttpClient);

  /** Vue societe (exige `validation:read-all`) — accepte `?companyId=`. */
  listCompany(): Observable<readonly ValidationRequest[]> {
    return this.http
      .get<readonly ValidationRequestDto[]>('/validation-requests', tenantScoped())
      .pipe(map((dtos) => dtos.map(toValidationRequest)));
  }

  /**
   * Ma file. `pending=false` pour TOUS les statuts (le serveur ne filtre sur
   * PENDING que si `pending` ne vaut pas "false") : les onglets repartissent
   * ensuite cote client. Pas de `companyId` : la file est la mienne.
   */
  listMine(): Observable<readonly ValidationRequest[]> {
    return this.http
      .get<readonly ValidationRequestDto[]>('/validation-requests', {
        params: toParams({ assignedToMe: true, pending: false }),
      })
      .pipe(map((dtos) => dtos.map(toValidationRequest)));
  }

  /** La reponse ne porte pas les destinataires : l'appelant les conserve. */
  answer(id: string, command: AnswerCommand): Observable<ValidationRequest> {
    return this.http
      .post<ValidationRequestDto>(`/validation-requests/${id}/answer`, toAnswerBody(command))
      .pipe(map(toValidationRequest));
  }
}
