import type { DriveStep } from 'driver.js';

/**
 * Etapes de la visite guidee du tableau de bord. Filtrees a l'execution
 * (voir `TourService.start`) selon ce qui est effectivement present/visible
 * (ex. panneau "Ordres" absent si l'utilisateur n'a pas la permission).
 */
export function buildDashboardTourSteps(): DriveStep[] {
  return [
    {
      element: '[data-tour="stats"]',
      popover: {
        title: 'Vue d\'ensemble',
        description:
          'Nombre de machines, ordres de réparation ouverts, relevés reçus en direct et machines en défaut.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="sleep-banner"]',
      popover: {
        title: 'Machines en veille',
        description:
          'Signale les machines volontairement hors-ligne (sommeil programmé), pour ne pas les confondre avec une panne.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="machines"]',
      popover: {
        title: 'Parc de machines',
        description:
          'Une carte par machine avec le courant et la vibration mesurés en direct, mis à jour au fil de l\'eau.',
        side: 'top',
      },
    },
    {
      element: '[data-tour="orders"]',
      popover: {
        title: 'Ordres de réparation',
        description:
          'Dernier incident par machine : code d\'erreur, priorité et temps écoulé. Cliquez "Tous les ordres" pour le détail complet.',
        side: 'right',
      },
    },
    {
      element: '[data-tour="events"]',
      popover: {
        title: 'Relevés récents',
        description: 'Flux des 8 dernières mesures reçues des capteurs depuis l\'ouverture de la page.',
        side: 'left',
      },
    },
    {
      element: '[data-tour="analytics"]',
      popover: {
        title: 'Analytique',
        description:
          'Temps d\'arrêt, MTTR, MTBF et alertes sur la période, avec le résumé du modèle ML.',
        side: 'top',
      },
    },
  ];
}
