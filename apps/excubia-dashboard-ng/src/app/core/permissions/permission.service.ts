import { Injectable, computed, inject, type Signal } from '@angular/core';
import { Store } from '@ngrx/store';
import { selectPermissions } from '@core/state/auth/auth.selectors';
import type { Permission } from './permission';

/**
 * Repond a "l'utilisateur courant peut-il … ?" a partir des permissions que le
 * serveur lui accorde (`GET /auth/me`).
 *
 * Aucune table role -> droits ici : les roles sont dynamiques cote serveur, et
 * toute copie locale divergerait. Ce service ne fait qu'interroger la liste.
 *
 * Defense en profondeur, pas securite : le serveur reste seul juge (403/404).
 * Le but est de ne pas proposer une action vouee a echouer.
 */
@Injectable({ providedIn: 'root' })
export class PermissionService {
  private readonly permissions = inject(Store).selectSignal(selectPermissions);
  private readonly granted = computed(() => new Set(this.permissions()));

  /** Un signal par cle, cree une fois : un template peut le lire sans cout. */
  private readonly signals = new Map<Permission, Signal<boolean>>();

  /** Signal, pour les templates et les `computed`. */
  can(permission: Permission): Signal<boolean> {
    let signal = this.signals.get(permission);
    if (!signal) {
      signal = computed(() => this.granted().has(permission));
      this.signals.set(permission, signal);
    }
    return signal;
  }

  /** Lecture ponctuelle, pour les guards. Vrai si AU MOINS une cle est accordee. */
  hasAny(...permissions: readonly Permission[]): boolean {
    const granted = this.granted();
    return permissions.some((permission) => granted.has(permission));
  }
}
