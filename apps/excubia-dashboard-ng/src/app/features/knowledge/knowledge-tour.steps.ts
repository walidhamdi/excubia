import type { DriveStep } from 'driver.js';

/**
 * Etapes de la visite guidee de la base de connaissances, element par element
 * dans l'ordre de lecture. Filtrees a l'execution (voir `TourService.start`) :
 * bouton de creation sans `knowledge:create`, ligne et badge « Validée » sans
 * fiche correspondante... Les selecteurs de ligne visent la PREMIERE fiche.
 *
 * Le role des fiches suit le serveur : compteur incremente a la resolution
 * d'un ordre (`knowledge-base-recorder.ts`), premiere solution reprise dans
 * les ordres automatiques (`knowledge-base-hint-provider.ts`).
 */
export function buildKnowledgeTourSteps(): DriveStep[] {
  return [
    // --- Creation -------------------------------------------------------------
    {
      element: '[data-tour="kb-create"]',
      popover: {
        title: 'Nouvelle fiche',
        description:
          'Crée une fiche pour un code erreur : titre, marque et modèle concernés, symptômes, causes, solutions, pièces et temps de réparation estimé.',
        side: 'bottom',
      },
    },

    // --- Filtres --------------------------------------------------------------
    {
      element: '[data-tour="kb-filter-brand"]',
      popover: {
        title: 'Filtre par marque',
        description: 'Ne garde que les fiches de la marque choisie. La croix vide le filtre.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="kb-filter-type"]',
      popover: {
        title: 'Filtre par modèle',
        description: 'Ne garde que les fiches d\'un modèle de machine précis.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="kb-filter-code"]',
      popover: {
        title: 'Code erreur',
        description:
          'Recherche exacte (pas de recherche partielle) : tapez le code complet puis Entrée, ou quittez le champ, pour appliquer le filtre.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="kb-filter-reset"]',
      popover: {
        title: 'Réinitialiser',
        description: 'Efface tous les filtres d\'un coup. Le bouton n\'est actif que lorsqu\'au moins un filtre est appliqué.',
        side: 'bottom',
      },
    },

    // --- Liste des fiches -----------------------------------------------------
    {
      element: '[data-tour="kb-table"]',
      popover: {
        title: 'Fiches de panne',
        description:
          'Une fiche par code erreur et par machine, triée par nombre d\'occurrences : les pannes les plus fréquentes en haut. Résoudre un ordre avec un code inconnu crée automatiquement une fiche vide à compléter.',
        side: 'top',
      },
    },
    {
      element: '[data-tour="kb-col-code"]',
      popover: {
        title: 'Code',
        description: 'Le code erreur remonté par la machine, affiché en rouge.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="kb-col-title"]',
      popover: {
        title: 'Fiche',
        description:
          'Le titre de la fiche. Le badge vert « Validée » indique que son contenu a été validé par une personne habilitée.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="kb-col-machine"]',
      popover: {
        title: 'Machine',
        description:
          'La marque et, en dessous, le modèle concernés. « — » signale une fiche générique, valable pour toutes les machines de la société.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="kb-col-occurrences"]',
      popover: {
        title: 'Occurrences',
        description: 'Nombre de fois où la panne a été résolue : le compteur augmente à chaque ordre clôturé avec ce code.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="kb-col-solutions"]',
      popover: {
        title: 'Solutions',
        description:
          'Nombre de solutions renseignées. La première est ajoutée automatiquement à la description des ordres créés par la machine pour ce code ; 0 signifie que la fiche reste à compléter.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="kb-col-avg-time"]',
      popover: {
        title: 'Temps moyen',
        description: 'Temps de réparation estimé saisi sur la fiche. « — » quand il n\'a pas été renseigné.',
        side: 'left',
      },
    },
    {
      element: '[data-tour="kb-row-title"]',
      popover: {
        title: 'Ouvrir une fiche',
        description:
          'Cliquez sur le titre pour voir le détail : symptômes, causes, solutions, pièces, et l\'historique des interventions réalisées sur ce code.',
        side: 'bottom',
      },
    },
    {
      element: '[data-tour="kb-validated"]',
      popover: {
        title: 'Fiche validée',
        description: 'Contenu validé par une personne habilitée (bouton « Valider » du détail). Une fiche sans ce badge peut être incomplète : à relire avant de s\'y fier.',
        side: 'bottom',
      },
    },
  ];
}
