import { inject } from '@angular/core';
import type { HttpInterceptorFn } from '@angular/common/http';
import { environment } from '@env/environment';
import { TokenStore } from '@core/tokens/token-store';

/** Chemins joignables sans session — le serveur les expose en @Public(). */
const ANONYMOUS_PATHS: readonly string[] = ['/auth/login', '/auth/refresh'];

/**
 * Vrai si l'URL (deja resolue par `apiUrlInterceptor`) vise NOTRE API. Le jeton
 * ne part jamais ailleurs : ni vers un boitier Jetson du reseau local, ni vers
 * un service tiers qu'une feature appellerait en URL absolue.
 */
export const isApiUrl = (url: string, apiUrl: string = environment.apiUrl): boolean =>
  url === apiUrl || url.startsWith(`${apiUrl}/`) || url.startsWith(`${apiUrl}?`);

/**
 * Attache le jeton d'acces, aux seules requetes destinees a l'API.
 *
 * L'API est fail-closed : toute route hors login et health check exige un
 * `Authorization: Bearer`. Centraliser ici garantit qu'un service API nouveau
 * est authentifie sans que son auteur ait a y penser.
 */
export const authInterceptor: HttpInterceptorFn = (request, next) => {
  if (!isApiUrl(request.url)) return next(request);
  if (ANONYMOUS_PATHS.some((path) => request.url.includes(path))) return next(request);

  const token = inject(TokenStore).read();
  if (!token) return next(request);

  return next(request.clone({ setHeaders: { Authorization: `Bearer ${token}` } }));
};
