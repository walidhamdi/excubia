import { inject } from '@angular/core';
import { Router, type CanActivateFn, type UrlTree } from '@angular/router';
import { Store } from '@ngrx/store';
import { PermissionService } from '@core/permissions/permission.service';
import { selectCurrentRole } from '@core/state/auth/auth.selectors';
import { NotificationService } from '@core/errors/notification.service';
import { NAVIGATION } from '@core/layout/navigation';
import type { Permission } from '@core/permissions/permission';

/**
 * Premiere section que l'utilisateur a le droit d'ouvrir, sinon l'ecran
 * "aucun acces". Jamais `/` : `/` redirige elle-meme ici, on bouclerait.
 */
export const firstAllowedSection = (): UrlTree => {
  const permissions = inject(PermissionService);
  const role = inject(Store).selectSignal(selectCurrentRole)();
  const section = NAVIGATION.find(
    (item) => permissions.hasAny(...item.anyOf) && (!item.roles || (role !== null && item.roles.includes(role))),
  );
  return inject(Router).parseUrl(section?.path ?? '/no-access');
};

/**
 * Restreint une route aux detenteurs d'AU MOINS une des permissions.
 *
 * Defense en profondeur, PAS securite : le serveur refuse deja ces routes. Le
 * guard evite d'afficher un ecran incapable de charger quoi que ce soit.
 */
export const requirePermission =
  (...anyOf: readonly Permission[]): CanActivateFn =>
  () => {
    if (inject(PermissionService).hasAny(...anyOf)) return true;

    inject(NotificationService).warn("Vous n'avez pas accès à cette section.");
    return firstAllowedSection();
  };
