import type { Permission } from '@core/permissions/permission';
import type { Role } from '@core/models/role.model';
import type { NavigationItem } from './components/sidebar/sidebar';

export interface GuardedNavigationItem extends NavigationItem {
  /** Section visible si l'utilisateur detient AU MOINS une de ces permissions. */
  readonly anyOf: readonly Permission[];
  /**
   * Restriction supplementaire par role historique, pour les vues qui n'ont de
   * sens que pour un metier (ex. "Mon activite" pour un technicien).
   */
  readonly roles?: readonly Role[];
}

/**
 * Sections de l'application, dans l'ordre du menu.
 *
 * Source unique : le menu, la page d'accueil par defaut et la redirection d'un
 * guard lisent tous cette liste. Un utilisateur ne peut donc jamais etre
 * renvoye vers une section que le menu lui cache.
 */
export const NAVIGATION: readonly GuardedNavigationItem[] = [
  { group: 'Exploitation', label: 'Tableau de bord', icon: 'pi pi-gauge', path: '/dashboard', anyOf: ['machine:read'] },
  { group: 'Exploitation', label: 'Ordres de réparation', icon: 'pi pi-wrench', path: '/repair-orders', anyOf: ['ticket:read'] },
  {
    group: 'Exploitation',
    label: 'Mon activité',
    icon: 'pi pi-user',
    path: '/my-activity',
    anyOf: ['ticket:read'],
    roles: ['TECHNICIAN'],
  },
  {
    group: 'Exploitation',
    label: 'Validations',
    icon: 'pi pi-check-square',
    path: '/validations',
    anyOf: ['validation:read', 'validation:read-all'],
    badge: 'validations',
  },
  { group: 'Exploitation', label: 'Analytique', icon: 'pi pi-chart-bar', path: '/analytics', anyOf: ['analytics:read'] },
  { group: 'Parc', label: 'Machines', icon: 'pi pi-cog', path: '/machines', anyOf: ['machine:read'] },
  { group: 'Parc', label: 'Boîtiers', icon: 'pi pi-microchip', path: '/jetsons', anyOf: ['jetson:read'] },
  { group: 'Parc', label: 'Base de connaissances', icon: 'pi pi-book', path: '/knowledge', anyOf: ['knowledge:read'] },
  { group: 'Parc', label: 'Zones', icon: 'pi pi-map-marker', path: '/zones', anyOf: ['zone:read'] },
  { group: 'Administration', label: 'Personnel', icon: 'pi pi-users', path: '/staff', anyOf: ['user:read'] },
  { group: 'Administration', label: 'Sociétés', icon: 'pi pi-building', path: '/companies', anyOf: ['company:read'] },
  {
    group: 'Administration',
    label: 'Réglages',
    icon: 'pi pi-sliders-h',
    path: '/settings',
    anyOf: ['escalation:read', 'plannedstop:read', 'learning:manage', 'role:read'],
  },
  { group: 'Administration', label: 'Santé système', icon: 'pi pi-heart', path: '/system-health', anyOf: ['systemhealth:read'] },
];
