import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';

/**
 * Referentiel de competences (`GET /skills`) — fichier versionne cote serveur.
 *
 * C'est une SUGGESTION : `User.skills` accepte des valeurs libres. Non scope
 * par societe : la liste ne contient aucune donnee client.
 */
@Injectable({ providedIn: 'root' })
export class SkillApiService {
  private readonly http = inject(HttpClient);

  list(): Observable<readonly string[]> {
    return this.http.get<{ skills?: readonly string[] }>('/skills').pipe(map((body) => body.skills ?? []));
  }
}
