import { Injectable, inject } from '@angular/core';
import { tenantScoped } from '@core/http/http-context';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import type {
  AssignTechnicianCommand,
  AssignZoneCommand,
  AssignedTechnician,
  CreateMachineCommand,
  Machine,
} from './machine.model';
import type { AssignedTechnicianDto, MachineDto } from './machine.dto';
import { toAssignedTechnician, toMachine } from './machine.mapper';

@Injectable({ providedIn: 'root' })
export class MachineApiService {
  private readonly http = inject(HttpClient);

  list(): Observable<readonly Machine[]> {
    return this.http
      .get<readonly MachineDto[]>('/machines', tenantScoped())
      .pipe(map((dtos) => dtos.map(toMachine)));
  }

  /**
   * Le serveur genere le matricule et le renvoie : c'est cette chaine qu'il
   * faut flasher sur le Jetson, et c'est la raison pour laquelle la machine
   * creee remonte entiere plutot qu'un simple identifiant.
   */
  create(command: CreateMachineCommand): Observable<Machine> {
    return this.http
      .post<MachineDto>('/machines', {
        name: command.name,
        type: command.type,
        brand: command.brand,
        line: command.line ?? undefined,
        zoneId: command.zoneId,
        companyId: command.companyId ?? undefined,
      })
      .pipe(map(toMachine));
  }

  /**
   * Endpoint dedie, et non un `update` generique : le serveur y resynchronise
   * `Machine.zone` (le libelle texte dont dependent encore l'escalade et les
   * analytics) avec la zone assignee.
   */
  assignZone(command: AssignZoneCommand): Observable<Machine> {
    return this.http
      .put<MachineDto>(`/machines/${command.machineId}/zone`, { zoneId: command.zoneId })
      .pipe(map(toMachine));
  }

  assignTechnician(command: AssignTechnicianCommand): Observable<readonly AssignedTechnician[]> {
    return this.http
      .post<readonly AssignedTechnicianDto[]>(
        `/machines/${command.machineId}/technicians/${command.technicianId}`,
        {},
      )
      .pipe(map((dtos) => dtos.map(toAssignedTechnician)));
  }

  unassignTechnician(command: AssignTechnicianCommand): Observable<readonly AssignedTechnician[]> {
    return this.http
      .delete<readonly AssignedTechnicianDto[]>(
        `/machines/${command.machineId}/technicians/${command.technicianId}`,
      )
      .pipe(map((dtos) => dtos.map(toAssignedTechnician)));
  }

  remove(id: string): Observable<void> {
    return this.http.delete<void>(`/machines/${id}`);
  }

  /** Une seule machine — jamais la liste entiere pour en trouver une. */
  get(id: string): Observable<Machine> {
    return this.http.get<MachineDto>(`/machines/${id}`).pipe(map(toMachine));
  }

  /**
   * Acquitte l'etat d'erreur affiche. Reponse PARTIELLE (boitier sans sa
   * presence) : a fusionner avec `patchMachine`, pas a substituer.
   */
  reset(id: string): Observable<MachineDto> {
    return this.http.post<MachineDto>(`/machines/${id}/reset`, {});
  }

  /**
   * `userId` est facultatif dans le schema Joi et le serveur ne le lit que
   * pour la trace : on ne l'envoie pas, l'auteur est deja dans le jeton.
   * Reponse sans aucune relation : a fusionner avec `patchMachine`.
   */
  wake(id: string): Observable<MachineDto> {
    return this.http.post<MachineDto>(`/machines/${id}/wake`, { method: 'ADMIN_DASHBOARD' });
  }

  extendSleep(id: string, additionalMinutes: number): Observable<MachineDto> {
    return this.http.post<MachineDto>(`/machines/${id}/wake-extend`, { additionalMinutes });
  }
}
