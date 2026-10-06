import type { DriveStep } from 'driver.js';

/**
 * Etapes de la visite guidee de la page Zones, element par element, dans
 * l'ordre de lecture. Filtrees a l'execution (voir `TourService.start`) selon
 * ce qui est present : avertissement de societe a selectionner, boutons
 * Renommer et Supprimer selon les droits. Les selecteurs de ligne visent la
 * PREMIERE zone de la table.
 *
 * Regles de renommage et de suppression : `zones.service.ts` cote serveur.
 */
export function buildZonesTourSteps(): DriveStep[] {
  return [
    {
      element: '[data-tour="zones-header"]',
      popover: {
        title: 'Zones',
        description:
          'Les zones découpent l\'usine en secteurs : chaque machine peut être rattachée à une zone, et la page Machines les regroupe ainsi. Le sous-titre indique combien de zones existent.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="zones-create"]',
      popover: {
        title: 'Ajouter une zone',
        description:
          'Crée une zone en lui donnant un nom. Le bouton est grisé sans le droit de création, ou tant qu\'aucune société n\'est sélectionnée dans l\'en-tête.',
        side: 'left',
      },
    },
    {
      element: '[data-tour="zones-company-warning"]',
      popover: {
        title: 'Société à sélectionner',
        description:
          'Une zone appartient toujours à une société : choisissez-en une dans l\'en-tête pour pouvoir en créer.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="zones-search"]',
      popover: {
        title: 'Recherche',
        description: 'Filtre la table sur le nom de la zone, au fil de la frappe.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="zone-name"]',
      popover: {
        title: 'Zone',
        description:
          'Le nom de la zone, classé par ordre alphabétique. L\'étiquette grise à côté indique la société à laquelle elle appartient.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="zone-machines"]',
      popover: {
        title: 'Machines',
        description:
          'Nombre de machines rattachées à la zone. Les affectations se font depuis la page Machines.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="zone-rename"]',
      popover: {
        title: 'Renommer',
        description:
          'Change le nom de la zone ; le nouveau nom est aussi reporté sur toutes ses machines.',
        side: 'left',
      },
    },
    {
      element: '[data-tour="zone-delete"]',
      popover: {
        title: 'Supprimer',
        description:
          'Supprime définitivement la zone, après confirmation par mot de passe. Refusé tant que des machines y sont rattachées : désassignez-les d\'abord.',
        side: 'left',
      },
    },
  ];
}
