import type { Presentation } from '@shared/labels';
import type { Jetson } from '@domain/jetsons/jetsons.model';

/**
 * Statut derive d'un boitier. Local a la feature tant que `@shared/labels`
 * n'a pas de table `jetson` (demande faite) ; meme contrat : valeur inconnue
 * affichee brute, en gris.
 */
const JETSON_STATUS: Readonly<Record<string, Presentation>> = {
  UNALLOCATED: { label: 'Non alloué', severity: 'secondary' },
  AVAILABLE: { label: 'Disponible', severity: 'info' },
  BOUND: { label: 'En service', severity: 'success' },
};

export const presentJetsonStatus = (status: string): Presentation =>
  JETSON_STATUS[status] ?? { label: status, severity: 'secondary' };

export const JETSON_COMMAND_LABELS: Readonly<Record<string, { label: string; icon: string }>> = {
  power: { label: 'Marche / arrêt', icon: 'pi pi-power-off' },
  refresh: { label: 'Rafraîchir', icon: 'pi pi-refresh' },
  'check-sensors': { label: 'Vérifier les capteurs', icon: 'pi pi-search' },
};

/** Dit exactement ce qui part et ce qui reste : on retire un capteur, pas l'historique de la machine. */
export const removalMessage = (jetson: Jetson): string =>
  `« ${jetson.displayName} » sera définitivement retiré de la flotte, avec son dernier heartbeat et son ` +
  `historique d'affectations.` +
  (jetson.machine ? ` Il est lié à « ${jetson.machine.name} » : il en sera d'abord détaché.` : '') +
  ' La machine, ses événements et ses ordres de réparation sont conservés.';
