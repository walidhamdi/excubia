import type { DriveStep } from 'driver.js';

/**
 * Etapes de la visite guidee de la page Personnel, element par element dans
 * l'ordre de lecture. Filtrees a l'execution (voir `TourService.start`) selon
 * ce qui est present : boutons sans les permissions `user:*` / `role:assign`,
 * avertissement « societe a selectionner » hors SUPER_ADMIN, badge
 * « Desactive »... Les selecteurs de ligne visent le PREMIER membre affiche.
 */
export function buildStaffTourSteps(): DriveStep[] {
  return [
    // --- En-tete --------------------------------------------------------------
    {
      element: '[data-tour="staff-create"]',
      popover: {
        title: 'Ajouter un membre',
        description:
          'Crée un compte pour la société : nom, e-mail, téléphone, rôle, zone(s), compétences et mot de passe. Technicien est proposé par défaut.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="staff-company-warning"]',
      popover: {
        title: 'Société à sélectionner',
        description:
          'En super-admin, choisissez d\'abord une société dans l\'en-tête : le nouveau membre y sera rattaché. D\'ici là, le bouton d\'ajout reste grisé.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="staff-search"]',
      popover: {
        title: 'Recherche',
        description:
          'Filtre la liste à la frappe sur le nom, l\'e-mail, le rôle, les zones et les compétences, sans tenir compte des accents ni des majuscules.',
        side: 'bottom',
      },
    },

    // --- Tableau --------------------------------------------------------------
    {
      element: '[data-tour="staff-table"]',
      popover: {
        title: 'Liste du personnel',
        description:
          'Les comptes de la société sélectionnée (de toutes les sociétés pour un super-admin sans sélection), par ordre alphabétique. Au-delà de 25 membres, la liste est découpée en pages.',
        side: 'top',
      },
    },
    {
      element: '[data-tour="staff-col-member"]',
      popover: {
        title: 'Membre',
        description:
          'Nom et adresse e-mail de connexion. Cliquez sur l\'en-tête pour trier par nom, dans un sens puis dans l\'autre.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="staff-disabled"]',
      popover: {
        title: 'Compte désactivé',
        description: 'Ce compte existe toujours mais ne peut plus se connecter.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="staff-col-role"]',
      popover: {
        title: 'Rôle',
        description:
          'Le rôle fixe ce que le membre peut voir et faire dans l\'application. Badge bleu : rôle rattaché au compte ; gris : seul le type de compte de base est connu.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="staff-col-zones"]',
      popover: {
        title: 'Zone(s)',
        description: 'Zones de l\'usine auxquelles le membre est affecté. « — » s\'il n\'en a aucune.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="staff-col-skills"]',
      popover: {
        title: 'Compétences',
        description:
          'Savoir-faire déclarés du membre. Les trois premiers sont affichés, « +N » indique combien d\'autres sont renseignés.',
        side: 'bottom',
      },
    },

    // --- Actions de la premiere ligne -----------------------------------------
    {
      element: '[data-tour="staff-edit"]',
      popover: {
        title: 'Modifier',
        description:
          'Ouvre la fiche du membre pour corriger ses coordonnées, zones et compétences, ou changer son rôle. Chaque partie n\'est modifiable qu\'avec le droit correspondant.',
        side: 'left',
      },
    },
    {
      element: '[data-tour="staff-delete"]',
      popover: {
        title: 'Supprimer',
        description:
          'Supprime définitivement le compte, après confirmation par votre mot de passe. Absent sur votre propre ligne : on ne peut pas supprimer son compte.',
        side: 'left',
      },
    },
  ];
}
