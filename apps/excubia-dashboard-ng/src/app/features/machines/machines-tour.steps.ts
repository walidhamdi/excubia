import type { DriveStep } from 'driver.js';

/**
 * Etapes de la visite guidee de la page Machines, element par element, dans
 * l'ordre de lecture. Filtrees a l'execution (voir `TourService.start`) selon
 * ce qui est present : boutons d'affectation et de suppression selon les
 * droits, pastille techniciens sans technicien affecte... Les selecteurs de
 * ligne visent la PREMIERE machine de la liste.
 *
 * Couleurs d'etat : `@shared/labels` (STATE_CATEGORY, MACHINE_STATUS) et
 * `machine-display.ts` — les modifier ensemble.
 */
export function buildMachinesTourSteps(): DriveStep[] {
  return [
    // --- En-tete et outils --------------------------------------------------
    {
      element: '[data-tour="machines-header"]',
      popover: {
        title: 'Parc de machines',
        description:
          'Le sous-titre résume le parc : nombre total de machines, combien n\'ont aucun boîtier branché, et pendant une recherche combien sont affichées.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="machines-create"]',
      popover: {
        title: 'Créer une machine',
        description:
          'Déclare une nouvelle machine (nom, marque, type, ligne, zone). Excubia génère alors son matricule. Le bouton est grisé sans le droit de création, ou tant qu\'aucune société n\'est sélectionnée dans l\'en-tête.',
        side: 'left',
      },
    },
    {
      element: '[data-tour="machines-company-warning"]',
      popover: {
        title: 'Société à sélectionner',
        description:
          'Une machine appartient toujours à une société : choisissez-en une dans l\'en-tête pour pouvoir en créer.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="machines-search"]',
      popover: {
        title: 'Recherche',
        description:
          'Filtre la liste au fil de la frappe sur le nom, le matricule, la marque, le type, la ligne, la zone ou le nom du boîtier. Les accents et majuscules sont ignorés.',
        side: 'bottom',
      },
    },

    // --- Liste --------------------------------------------------------------
    {
      element: '[data-tour="machines-group"]',
      popover: {
        title: 'Regroupement par zone',
        description:
          'Les machines sont rangées par zone, avec leur nombre entre parenthèses. Les machines rattachées à aucune zone apparaissent en tête, en orange : affectez-leur une zone.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="machine-row"]',
      popover: {
        title: 'Ligne machine',
        description:
          'Une ligne par machine : son nom (cliquez dessus pour ouvrir sa fiche), puis sa marque, son type et sa ligne de production.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="machine-state"]',
      popover: {
        title: 'État de la machine',
        description:
          'En marche (vert), Au repos (bleu), En défaut (rouge), Arrêt planifié (orange), En veille (gris), ou Télémétrie perdue (foncé) quand le boîtier ne remonte plus de données. Une machine en défaut demande une intervention.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="machine-jetson"]',
      popover: {
        title: 'Boîtier',
        description:
          'Le boîtier (Jetson) branché sur la machine et sa présence : en bleu s\'il est en ligne, en gris s\'il ne donne plus signe de vie. « Aucun boîtier branché » (orange) : la machine n\'envoie aucune mesure.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="machine-technicians"]',
      popover: {
        title: 'Techniciens',
        description: 'Nombre de techniciens affectés à cette machine.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="machine-matricule"]',
      popover: {
        title: 'Matricule',
        description:
          'Identifiant unique généré par Excubia à la création de la machine : c\'est la chaîne à reporter sur le boîtier pour qu\'il lui associe ses mesures.',
        side: 'bottom',
      },
    },

    // --- Actions de la ligne ------------------------------------------------
    {
      element: '[data-tour="machine-assign"]',
      popover: {
        title: 'Zone et techniciens',
        description:
          'Ouvre l\'affectation de la machine : choisir sa zone, et affecter ou retirer des techniciens.',
        side: 'left',
      },
    },
    {
      element: '[data-tour="machine-delete"]',
      popover: {
        title: 'Supprimer',
        description:
          'Supprime définitivement la machine, avec ses événements et ses ordres de réparation. Votre mot de passe est demandé pour confirmer.',
        side: 'left',
      },
    },
    {
      element: '[data-tour="machine-open"]',
      popover: {
        title: 'Ouvrir la fiche',
        description:
          'Ouvre la fiche détaillée de la machine : état et veille, ordres de réparation, temps d\'arrêt, courbes des capteurs et derniers relevés.',
        side: 'left',
      },
    },
  ];
}
