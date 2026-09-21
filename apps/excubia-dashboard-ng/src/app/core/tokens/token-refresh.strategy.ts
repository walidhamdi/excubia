import { Injectable } from '@angular/core';
import { Observable, of } from 'rxjs';

/**
 * Que faire quand le serveur repond 401.
 *
 * L'API n'expose aujourd'hui NI endpoint de rafraichissement, NI jeton de
 * refresh : `/auth/login` delivre un unique JWT valable 24 h. Impossible donc
 * de rafraichir quoi que ce soit — mais la decision est isolee derriere cette
 * abstraction, et non cablee dans l'intercepteur. Le jour ou le backend
 * exposera `/auth/refresh`, on substituera une implementation ; l'intercepteur
 * ne bougera pas (ouvert a l'extension, ferme a la modification).
 */
@Injectable({ providedIn: 'root', useFactory: () => new NoRefreshStrategy() })
export abstract class TokenRefreshStrategy {
  /**
   * Emet le nouveau jeton, ou `null` si la session est irrecuperable — auquel
   * cas l'appelant doit deconnecter.
   */
  abstract refresh(): Observable<string | null>;
}

/** Strategie courante : pas de rafraichissement possible, la session tombe. */
@Injectable({ providedIn: 'root' })
export class NoRefreshStrategy extends TokenRefreshStrategy {
  refresh(): Observable<string | null> {
    return of(null);
  }
}
