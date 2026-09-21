import { Injectable } from '@angular/core';

/**
 * Ou vit le jeton d'acces.
 *
 * Abstraction plutot qu'appel direct a `localStorage` pour trois raisons :
 * les tests n'ont pas a simuler le navigateur, un passage en cookie httpOnly
 * ou en memoire ne touchera qu'une classe, et aucune feature ne peut lire le
 * jeton par un chemin detourne.
 */
@Injectable({ providedIn: 'root', useFactory: () => new LocalStorageTokenStore() })
export abstract class TokenStore {
  abstract read(): string | null;
  abstract write(token: string): void;
  abstract clear(): void;
}

const STORAGE_KEY = 'excubia_token';

/**
 * Implementation par defaut. La cle est partagee avec le dashboard React tant
 * que les deux applications coexistent : une session ouverte dans l'une reste
 * valable dans l'autre pendant la migration.
 */
@Injectable({ providedIn: 'root' })
export class LocalStorageTokenStore extends TokenStore {
  read(): string | null {
    return localStorage.getItem(STORAGE_KEY);
  }

  write(token: string): void {
    localStorage.setItem(STORAGE_KEY, token);
  }

  clear(): void {
    localStorage.removeItem(STORAGE_KEY);
  }
}
