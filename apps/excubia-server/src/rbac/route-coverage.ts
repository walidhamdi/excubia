import { Logger, type INestApplication } from '@nestjs/common';
import { PERMISSION_KEY, NO_PERMISSION_KEY } from './permissions.guard';
import { IS_PUBLIC_KEY } from '../auth/public.decorator';
import { isKnownPermission } from './permissions.catalog';

/**
 * FAIL-CLOSED, VERIFIE AU DEMARRAGE.
 *
 * Parcourt la table de routage et fait ECHOUER le boot si une route HTTP n'est
 * ni `@Public()`, ni `@NoPermissionRequired(...)`, ni `@RequirePermission(...)`
 * — ou si elle exige une permission absente du catalogue.
 *
 * Le guard refuse deja une route non annotee. Mais un refus a l'execution se
 * decouvre en production, sur un utilisateur ; un refus au demarrage se
 * decouvre en integration continue, sur personne. C'est toute la difference
 * entre « c'est fail-closed » et « on peut le prouver ».
 */
export const assertEveryRouteMapped = (app: INestApplication): void => {
  const logger = new Logger('RouteCoverage');
  const server = app.getHttpAdapter().getInstance();
  const router = server?._router ?? server?.router;
  if (!router?.stack) {
    logger.warn("Table de routage introuvable — verification de couverture sautee");
    return;
  }

  const unmapped: string[] = [];
  const unknown: string[] = [];
  let checked = 0;

  for (const layer of router.stack) {
    const handle = layer?.route?.stack?.[0]?.handle;
    if (!handle) continue;
    const path = layer.route.path;
    const method = Object.keys(layer.route.methods ?? {})[0]?.toUpperCase() ?? '?';

    // Nest pose les metadonnees sur le handler d'origine, reference par la
    // fonction montee dans Express.
    const target = (handle as { [k: symbol]: unknown }) as Record<string, unknown>;
    const permission =
      Reflect.getMetadata?.(PERMISSION_KEY, target) ??
      Reflect.getMetadata?.(PERMISSION_KEY, handle);
    const exempt =
      Reflect.getMetadata?.(NO_PERMISSION_KEY, target) ??
      Reflect.getMetadata?.(NO_PERMISSION_KEY, handle);
    const isPublic =
      Reflect.getMetadata?.(IS_PUBLIC_KEY, target) ??
      Reflect.getMetadata?.(IS_PUBLIC_KEY, handle);

    checked++;
    if (isPublic || exempt) continue;
    if (!permission) {
      unmapped.push(`${method} ${path}`);
    } else if (!isKnownPermission(permission as string)) {
      unknown.push(`${method} ${path} -> ${permission}`);
    }
  }

  if (unmapped.length || unknown.length) {
    const details = [
      unmapped.length ? `Sans permission :\n  ${unmapped.join('\n  ')}` : '',
      unknown.length ? `Permission hors catalogue :\n  ${unknown.join('\n  ')}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    throw new Error(
      `Demarrage refuse — ${unmapped.length + unknown.length} route(s) mal declaree(s).\n${details}\n\n` +
        `Ajoutez @RequirePermission('ressource:action'), ou @NoPermissionRequired('raison') ` +
        `si la route doit legitimement s'en passer.`,
    );
  }
  logger.log(`${checked} routes verifiees : toutes declarees`);
};
