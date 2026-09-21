import type { HttpInterceptorFn } from '@angular/common/http';
import { environment } from '@env/environment';

/**
 * Prefixe les URL relatives par l'origine de l'API.
 *
 * Les services API declarent des chemins metier (`/machines`, `/zones`) et
 * ignorent ou l'API est deployee. Sans cela, chaque service reinjecterait une
 * base URL — la duplication exacte qui rend un changement d'environnement
 * risque.
 */
export const apiUrlInterceptor: HttpInterceptorFn = (request, next) => {
  if (!request.url.startsWith('/')) return next(request);
  return next(request.clone({ url: `${environment.apiUrl}${request.url}` }));
};
