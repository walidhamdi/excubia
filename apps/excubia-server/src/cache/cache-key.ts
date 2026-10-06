import { createHash } from 'crypto';
import { resolveCompanyFilter } from '../auth/company-scope';
import type { AuthUser } from '../auth/auth-user';

/**
 * Portee de lecture d'un appelant, sous forme de fragment de cle de cache.
 *
 * C'est la seule chose qui empeche une societe de recevoir l'agregat d'une
 * autre : TenantPrisma filtre la REQUETE, mais une reponse en cache ne passe
 * plus par la requete. La cle doit donc porter tout ce qui change la reponse.
 *
 * `resolveCompanyFilter` est appele d'abord pour ses EXCEPTIONS : un
 * `companyId` etranger doit etre refuse (403) aussi sur un succes de cache,
 * exactement comme sur le chemin non cache.
 *
 * Le role (enum d'isolation) fait partie de la cle par prudence : aucune de
 * ces lectures ne le consulte aujourd'hui, mais un narrowing technicien ajoute
 * demain ne doit pas pouvoir servir la vue d'un administrateur.
 */
export function readScopeKey(
  user: AuthUser | undefined,
  companyId?: string,
): string {
  if (!user) return 'unscoped';
  resolveCompanyFilter(user, companyId);
  return user.role === 'SUPER_ADMIN'
    ? `platform:${companyId ?? '*'}`
    : `company:${user.companyId}:${user.role}`;
}

/**
 * Arrondit un instant au debut de son intervalle de `bucketSec` secondes.
 *
 * Les dashboards envoient des fenetres glissantes (`from = maintenant - 30 j`,
 * a la milliseconde) : sans arrondi, deux appels n'auraient jamais la meme cle
 * et le cache ne servirait rien. Deux appels dans le meme intervalle partagent
 * la reponse du premier — l'ecart est de l'ordre du TTL, deja accepte.
 */
export function bucketTime(
  value: Date | string | undefined,
  bucketSec: number,
): string | undefined {
  if (value === undefined || value === '') return undefined;
  const ms = new Date(value).getTime();
  if (Number.isNaN(ms)) return String(value);
  const bucket = bucketSec * 1000;
  return new Date(Math.floor(ms / bucket) * bucket).toISOString();
}

/** Cle stable : l'ordre des proprietes et les `undefined` ne la changent pas. */
export function cacheKey(
  namespace: string,
  scope: string,
  params: object = {},
): string {
  const entries = params as Record<string, unknown>;
  const stable = Object.keys(entries)
    .sort()
    .filter(
      (k) =>
        entries[k] !== undefined && entries[k] !== null && entries[k] !== '',
    )
    .map((k) => [k, entries[k]]);
  const digest = createHash('sha1')
    .update(JSON.stringify(stable))
    .digest('hex')
    .slice(0, 16);
  return `${namespace}:${scope}:${digest}`;
}
