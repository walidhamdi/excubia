import { Injectable, inject } from '@angular/core';
import type { PreloadingStrategy, Route } from '@angular/router';
import { Observable, EMPTY, switchMap } from 'rxjs';
import { Store } from '@ngrx/store';
import { PermissionService } from '@core/permissions/permission.service';
import { selectCurrentRole } from '@core/state/auth/auth.selectors';
import { NAVIGATION } from '@core/layout/navigation';

const SECTION_PATHS = new Map(NAVIGATION.map((item) => [item.path.replace(/^\//, ''), item]));

/** Attend que le navigateur soit oisif : le prechargement ne dispute rien au premier rendu. */
const whenIdle = (): Observable<unknown> =>
  new Observable((subscriber) => {
    const done = () => {
      subscriber.next(true);
      subscriber.complete();
    };
    if ('requestIdleCallback' in window) {
      const handle = window.requestIdleCallback(done, { timeout: 5000 });
      return () => window.cancelIdleCallback(handle);
    }
    const handle = setTimeout(done, 2000);
    return () => clearTimeout(handle);
  });

/**
 * Prechargement des sections, mais seulement celles que l'utilisateur peut
 * ouvrir, et seulement une fois le navigateur oisif.
 *
 * `PreloadAllModules` telechargeait TOUT pour TOUT le monde : un technicien
 * recevait le code des societes, des roles, de l'analytique. Les sous-routes
 * (ex. `machines/:id`) ne sont atteintes qu'apres leur section parente, donc
 * deja autorisees.
 *
 * Le routeur relance le prechargement a chaque fin de navigation : avant la
 * connexion rien n'est autorise, apres elle les sections permises suivent.
 */
@Injectable({ providedIn: 'root' })
export class PermissionPreloading implements PreloadingStrategy {
  private readonly permissions = inject(PermissionService);
  private readonly role = inject(Store).selectSignal(selectCurrentRole);

  preload(route: Route, load: () => Observable<unknown>): Observable<unknown> {
    const section = route.path !== undefined ? SECTION_PATHS.get(route.path) : undefined;
    if (section) {
      const role = this.role();
      const allowed =
        this.permissions.hasAny(...section.anyOf) && (!section.roles || (role !== null && section.roles.includes(role)));
      if (!allowed) return EMPTY;
    }
    return whenIdle().pipe(switchMap(() => load()));
  }
}
