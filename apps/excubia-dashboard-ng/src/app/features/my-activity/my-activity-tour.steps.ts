import type { DriveStep } from 'driver.js';

/**
 * Etapes de la visite guidee de « Mon activite » (technicien), element par
 * element, dans l'ordre de lecture. Filtrees a l'execution (voir
 * `TourService.start`) selon ce qui est present : premiere intervention en
 * cours, section « Rouverts » (seulement s'il y en a), colonnes de
 * l'historique (seulement s'il contient au moins une ligne). Les etapes de
 * ligne visent la PREMIERE ligne.
 *
 * Les definitions suivent le partitionnement de `my-activity.ts` : les
 * modifier ensemble.
 */
export function buildMyActivityTourSteps(): DriveStep[] {
  return [
    // --- En-tete ------------------------------------------------------------
    {
      element: '[data-tour="ma-refresh"]',
      popover: {
        title: 'Actualiser',
        description: 'Recharge vos ordres pour voir les dernières affectations et mises à jour.',
        side: 'left',
      },
    },

    // --- Indicateurs --------------------------------------------------------
    {
      element: '[data-tour="ma-stat-mine"]',
      popover: {
        title: 'Mes ordres',
        description:
          'Tous les ordres de réparation qui vous concernent, quel que soit leur statut : ceux qui vous sont affectés, ceux que vous avez pris en charge et ceux que vous avez résolus.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ma-stat-progress"]',
      popover: {
        title: 'En cours',
        description:
          'Vos ordres encore à traiter (ouverts, affectés ou en cours). Le chiffre passe en orange dès qu\'il y en a au moins un.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ma-stat-resolved"]',
      popover: {
        title: 'Résolus',
        description: 'Vos ordres terminés : résolus, vérifiés par les capteurs ou clôturés.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ma-stat-average"]',
      popover: {
        title: 'Résolution moyenne',
        description:
          'Temps moyen entre la création d\'un de vos ordres et sa résolution, calculé sur vos ordres résolus. « — » tant que vous n\'en avez résolu aucun.',
        side: 'left',
      },
    },

    // --- Interventions en cours ---------------------------------------------
    {
      element: '[data-tour="ma-in-progress"]',
      popover: {
        title: 'En cours',
        description:
          'La liste de vos interventions à mener, la plus récente en haut. Le nombre entre parenthèses est le même que celui de la carte « En cours ».',
        side: 'top',
      },
    },
    {
      element: '[data-tour="ma-in-progress-item"]',
      popover: {
        title: 'Une intervention',
        description:
          'Machine, code erreur, description et date de création, avec la priorité et le statut à droite. Cliquez sur la ligne pour ouvrir l\'ordre ; le fermer vous ramène ici.',
        side: 'bottom',
      },
    },

    // --- Rouverts -----------------------------------------------------------
    {
      element: '[data-tour="ma-reopened"]',
      popover: {
        title: 'Rouverts',
        description:
          'Ordres que vous aviez traités et qui sont revenus, le plus souvent parce que les capteurs montrent la machine toujours en panne : le motif est affiché sous la machine. À reprendre en priorité.',
        side: 'top',
      },
    },

    // --- Historique ---------------------------------------------------------
    {
      element: '[data-tour="ma-history"]',
      popover: {
        title: 'Historique des interventions',
        description: 'Vos ordres résolus, du plus récent au plus ancien, 10 par page.',
        side: 'top',
      },
    },
    {
      element: '[data-tour="ma-history-machine"]',
      popover: {
        title: 'Machine',
        description: 'Machine réparée. Cliquez sur son nom pour rouvrir le détail de l\'ordre.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ma-history-problem"]',
      popover: {
        title: 'Problème',
        description:
          'Code erreur, puis votre rapport d\'intervention s\'il a été rempli, sinon la description de la panne.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ma-history-status"]',
      popover: {
        title: 'Statut',
        description:
          'Résolu, Vérifié (les capteurs confirment la réparation) ou Clôturé. La mention « incohérence » signale une réparation déclarée terminée alors que les capteurs montraient la machine toujours en panne.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ma-history-resolved"]',
      popover: {
        title: 'Résolu le',
        description: 'Date et heure à laquelle la réparation a été déclarée terminée.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="ma-history-duration"]',
      popover: {
        title: 'Durée',
        description: 'Temps total de l\'ordre, de sa création à sa résolution (attente comprise).',
        side: 'left',
      },
    },
  ];
}
