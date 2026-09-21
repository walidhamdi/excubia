import { inject } from '@angular/core';
import { Router, type CanActivateFn } from '@angular/router';
import { PermissionService } from '@core/permissions/permission.service';
import { NotificationService } from '@core/errors/notification.service';
import type { Capability } from '@core/permissions/capability.model';

/**
 * Restreint une route a une capacite.
 *
 * Defense en profondeur, PAS securite : le serveur refuse deja ces routes. Le
 * guard evite d'afficher un ecran incapable de charger quoi que ce soit, et de
 * laisser croire — via une URL tapee a la main — qu'une fonction existe.
 */
export const requireCapability =
  (capability: Capability): CanActivateFn =>
  () => {
    const permissions = inject(PermissionService);
    if (permissions.hasCapability(capability)) return true;

    inject(NotificationService).warn("Vous n'avez pas acces a cette section.");
    return inject(Router).createUrlTree(['/']);
  };
