import { resolveCompanyFilter } from './company-scope';
import type { AuthUser } from './auth-user';

/**
 * Filtre societe d'une LECTURE, pour les entites qui n'ont pas de `companyId`
 * a elles.
 *
 * Un evenement, un ordre de reparation ou un heartbeat n'appartient a personne
 * directement : il appartient a une MACHINE (ou a un BOITIER), qui appartient a
 * une societe. Le filtre passe donc par la relation — la meme regle que
 * TenantPrisma applique deja pour borner un role tenant.
 *
 * Ne mord que pour un SUPER_ADMIN, dont les lectures ne sont pas scopees : ces
 * helpers traduisent le selecteur de societe du dashboard. Pour tous les autres
 * roles TenantPrisma a deja filtre, et ils resolvent a `{}`. Un `companyId`
 * etranger reste refuse (403) plutot qu'ignore.
 *
 * Ces helpers existent parce que l'oubli s'est produit trois fois : ordres,
 * evenements, analytics. Un filtre qu'on doit se rappeler d'ecrire est un
 * filtre qu'on oubliera.
 */

/** Directement porte par l'entite : `{ companyId }` ou rien. */
export const companyIdScope = (
  user?: AuthUser,
  companyId?: string,
): Record<string, unknown> => (user ? resolveCompanyFilter(user, companyId) : {});

/** Porte par la machine liee : `{ machine: { companyId } }` ou rien. */
export const viaMachineScope = (
  user?: AuthUser,
  companyId?: string,
): Record<string, unknown> => {
  const filter = companyIdScope(user, companyId);
  return 'companyId' in filter ? { machine: { companyId: filter.companyId } } : {};
};

/**
 * Variante fusionnable : renvoie le contenu du `machine: {}` plutot que le
 * `machine: {}` lui-meme, pour se combiner avec un autre critere sur la
 * machine (le filtre de zone d'Analytics, par exemple) sans que l'un ecrase
 * l'autre.
 */
export const machineCriteria = (
  user?: AuthUser,
  companyId?: string,
): Record<string, unknown> => {
  const filter = companyIdScope(user, companyId);
  return 'companyId' in filter ? { companyId: filter.companyId } : {};
};
