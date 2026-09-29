import { inject } from '@angular/core';
import { Router, type UrlTree } from '@angular/router';
import { PermissionService } from '@core/permissions/permission.service';
import type { Permission } from '@core/permissions/permission';

export interface SettingsSection {
  readonly path: string;
  readonly label: string;
  readonly icon: string;
  /** Section visible (et route ouverte) avec AU MOINS une de ces permissions. */
  readonly anyOf: readonly Permission[];
}

/**
 * Sections des Reglages, dans l'ordre d'affichage. Source unique de la
 * navigation par onglets, des guards de route et de la redirection par defaut :
 * un onglet visible est toujours une route ouvrable, et inversement.
 */
export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { path: 'escalation', label: 'Escalade', icon: 'pi pi-megaphone', anyOf: ['escalation:read'] },
  { path: 'planned-stops', label: 'Arrêts planifiés', icon: 'pi pi-calendar', anyOf: ['plannedstop:read'] },
  { path: 'roles', label: 'Rôles & permissions', icon: 'pi pi-shield', anyOf: ['role:read'] },
  { path: 'learning', label: 'Apprentissage', icon: 'pi pi-graduation-cap', anyOf: ['learning:manage'] },
];

/** Premiere section ouverte a l'utilisateur ; l'ecran « aucun accès » sinon. */
export const firstAllowedSettingsSection = (): UrlTree => {
  const permissions = inject(PermissionService);
  const section = SETTINGS_SECTIONS.find((item) => permissions.hasAny(...item.anyOf));
  return inject(Router).parseUrl(section ? `/settings/${section.path}` : '/no-access');
};
