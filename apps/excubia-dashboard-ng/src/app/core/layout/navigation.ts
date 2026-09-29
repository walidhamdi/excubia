import type { Permission } from '@core/permissions/permission';
import type { NavigationItem } from './components/sidebar/sidebar';

export interface GuardedNavigationItem extends NavigationItem {
  /** Section visible si l'utilisateur detient AU MOINS une de ces permissions. */
  readonly anyOf: readonly Permission[];
}

/**
 * Sections de l'application, dans l'ordre du menu.
 *
 * Source unique : le menu, la page d'accueil par defaut et la redirection d'un
 * guard lisent tous cette liste. Un utilisateur ne peut donc jamais etre
 * renvoye vers une section que le menu lui cache.
 */
export const NAVIGATION: readonly GuardedNavigationItem[] = [
  { label: 'Machines', icon: 'pi pi-cog', path: '/machines', anyOf: ['machine:read'] },
  { label: 'Zones', icon: 'pi pi-map-marker', path: '/zones', anyOf: ['zone:read'] },
  { label: 'Personnel', icon: 'pi pi-users', path: '/staff', anyOf: ['user:read'] },
  { label: 'Sociétés', icon: 'pi pi-building', path: '/companies', anyOf: ['company:read'] },
];
