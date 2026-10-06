import type { DriveStep } from 'driver.js';

/**
 * Etapes de la visite guidee de la flotte de boitiers, element par element,
 * dans l'ordre de lecture. Filtrees a l'execution (voir `TourService.start`)
 * selon ce qui est present : declaration, boitiers detectes, colonne Societe
 * et suppression sont reserves a la plateforme (SUPER_ADMIN). Les selecteurs
 * de ligne visent la PREMIERE ligne de la table.
 *
 * Statuts et presence : derives cote serveur (`jetsons/jetson-status.ts`),
 * libelles dans `jetson-labels.ts` — les modifier ensemble.
 */
export function buildJetsonsTourSteps(): DriveStep[] {
  return [
    // --- En-tete --------------------------------------------------------------
    {
      element: '[data-tour="jetsons-header"]',
      popover: {
        title: 'Flotte de boîtiers',
        description:
          'Les boîtiers (Jetson) sont les appareils branchés sur les machines : ils relèvent les mesures de leurs capteurs et les transmettent à Excubia. Le sous-titre indique combien en compte la flotte.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="jetsons-declare"]',
      popover: {
        title: 'Déclarer un boîtier',
        description:
          'Ajoute un boîtier à la flotte. Laissez le matricule vide pour qu\'Excubia le génère : il s\'affiche une seule fois, à flasher sur l\'appareil. Sans société sélectionnée, le boîtier rejoint le pool plateforme.',
        side: 'left',
      },
    },
    {
      element: '[data-tour="jetsons-detected"]',
      popover: {
        title: 'Boîtiers détectés',
        description:
          'Boîtiers qui émettent sur le réseau sans être enregistrés. « Adopter » les inscrit dans la flotte (et peut les attribuer à une société) ; « Ignorer » les retire de la liste, jusqu\'à leur prochain signal.',
        side: 'bottom',
      },
    },

    // --- Indicateurs --------------------------------------------------------
    {
      element: '[data-tour="jetsons-stat-total"]',
      popover: {
        title: 'Boîtiers',
        description:
          'Nombre de boîtiers listés ci-dessous : ceux de votre société. Pour la plateforme, ceux de la société sélectionnée plus le pool non alloué, ou toute la flotte sans sélection.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="jetsons-stat-online"]',
      popover: {
        title: 'En ligne',
        description:
          'Boîtiers qui ont donné signe de vie récemment (heartbeat ou réponse au serveur). Un boîtier resté muet plus longtemps que son rythme d\'émission habituel passe hors ligne.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="jetsons-stat-bound"]',
      popover: {
        title: 'En service',
        description: 'Boîtiers actuellement branchés sur une machine, dont ils transmettent les mesures.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="jetsons-stat-unallocated"]',
      popover: {
        title: 'Non alloués',
        description:
          'Boîtiers du pool plateforme, attribués à aucune société. Le chiffre passe en orange dès qu\'il y en a un : ils attendent d\'être alloués.',
        side: 'bottom',
      },
    },

    // --- Recherche et table ---------------------------------------------------
    {
      element: '[data-tour="jetsons-search"]',
      popover: {
        title: 'Recherche',
        description: 'Filtre la table sur le nom, le matricule, la machine, la société ou le statut du boîtier.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="jetson-identity"]',
      popover: {
        title: 'Boîtier',
        description:
          'Nom du boîtier (cliquez pour ouvrir son détail) et son matricule complet, l\'identifiant gravé sur l\'appareil. Le bouton à côté le copie.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="jetson-status"]',
      popover: {
        title: 'Statut',
        description:
          'En service (vert) : branché sur une machine. Disponible (bleu) : alloué à une société mais sur aucune machine. Non alloué (gris) : dans le pool, attribué à personne.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="jetson-presence"]',
      popover: {
        title: 'Présence',
        description:
          'En ligne (vert) ou Hors ligne (gris), mis à jour en direct, avec l\'ancienneté du dernier signal reçu. « jamais » : le boîtier n\'a encore jamais émis.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="jetson-machine"]',
      popover: {
        title: 'Machine',
        description: 'La machine sur laquelle le boîtier est branché, ou « — » s\'il n\'est branché sur aucune.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="jetson-company"]',
      popover: {
        title: 'Société',
        description: 'La société à laquelle le boîtier est alloué. « Pool » : il appartient encore à la plateforme.',
        side: 'bottom',
      },
    },

    // --- Actions de la ligne ------------------------------------------------
    {
      element: '[data-tour="jetson-config"]',
      popover: {
        title: 'Configurer',
        description:
          'Ouvre le détail du boîtier : c\'est là qu\'on le renomme, le branche sur une machine ou l\'en détache, suit ses capteurs et lui envoie des commandes (et, pour la plateforme, l\'alloue à une société).',
        side: 'left',
      },
    },
    {
      element: '[data-tour="jetson-delete"]',
      popover: {
        title: 'Supprimer',
        description:
          'Retire définitivement le boîtier de la flotte, après confirmation par mot de passe. La machine qu\'il surveillait garde ses événements et ses ordres de réparation.',
        side: 'left',
      },
    },
  ];
}
