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
  /**
   * Ecrit l'access token et, s'il est fourni, le refresh token. Un refresh
   * absent n'efface PAS celui qu'on a : le perdre deconnecterait au bout de
   * 15 minutes.
   */
  abstract write(token: string, refreshToken?: string | null): void;
  abstract readRefresh(): string | null;
  abstract clear(): void;
}

const STORAGE_KEY = 'excubia_token';
const REFRESH_KEY = 'excubia_refresh';

/**
 * Implementation par defaut. Les cles sont partagees avec le dashboard React tant
 * que les deux applications coexistent : une session ouverte dans l'une reste
 * valable dans l'autre pendant la migration.
 */
@Injectable({ providedIn: 'root' })
export class LocalStorageTokenStore extends TokenStore {
  read(): string | null {
    return localStorage.getItem(STORAGE_KEY);
  }

  write(token: string, refreshToken?: string | null): void {
    localStorage.setItem(STORAGE_KEY, token);
    if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken);
  }

  readRefresh(): string | null {
    return localStorage.getItem(REFRESH_KEY);
  }

  clear(): void {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(REFRESH_KEY);
  }
}
