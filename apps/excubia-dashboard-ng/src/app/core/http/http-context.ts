import { HttpContext, HttpContextToken, HttpParams } from '@angular/common/http';

/**
 * La requete accepte `?companyId=` : le tenantInterceptor y ajoute la societe
 * pilotee par un SUPER_ADMIN.
 *
 * Opt-in PAR APPEL et non liste de chemins : la validation Joi du serveur
 * rejette tout parametre inconnu, donc ajouter `companyId` a un endpoint qui
 * ne l'attend pas produit un 400. Seul l'auteur du service API sait si son
 * endpoint l'accepte.
 */
export const TENANT_SCOPED = new HttpContextToken<boolean>(() => false);

/** Options d'une requete scopee par societe, avec d'eventuels parametres. */
export const tenantScoped = (
  params?: Record<string, string | number | boolean | null | undefined>,
): { context: HttpContext; params: HttpParams } => ({
  context: new HttpContext().set(TENANT_SCOPED, true),
  params: toParams(params),
});

/** Parametres de requete sans les valeurs absentes (Joi refuse `?x=` vide). */
export const toParams = (
  params?: Record<string, string | number | boolean | null | undefined>,
): HttpParams => {
  let result = new HttpParams();
  for (const [key, value] of Object.entries(params ?? {})) {
    if (value === null || value === undefined || value === '') continue;
    result = result.set(key, String(value));
  }
  return result;
};
